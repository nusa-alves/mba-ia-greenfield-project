import { getQueueToken } from '@nestjs/bullmq';
import { ConfigService } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { Queue, QueueEvents } from 'bullmq';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import videoQueueConfig from '../config/video-queue.config';
import { createUploadFixture } from '../test/upload-lifecycle.fixture';
import { VIDEO_PROCESSING_QUEUE } from './storage.constants';
import { StorageService } from './storage.service';
import { Video, VideoStatus } from './video.entity';
import { VideoWorkerModule } from './video-worker.module';
import { VideosModule } from './videos.module';

import { UploadLifecycleService } from './upload-lifecycle.service';
import { InvalidUploadStateException } from './videos.exceptions';
import {
  RECONCILE_JOB,
  VideoReconciliationService,
} from './video-reconciliation.service';

describe('video.reconcile', () => {
  let app: TestingModule;
  let queue: Queue;
  let events: QueueEvents;

  beforeAll(async () => {
    const options = {
      connection: { ...videoQueueConfig(), maxRetriesPerRequest: null },
      prefix: 'test-' + randomUUID(),
    };
    queue = new Queue(VIDEO_PROCESSING_QUEUE, options);
    events = new QueueEvents(VIDEO_PROCESSING_QUEUE, options);
    await events.waitUntilReady();
    app = await Test.createTestingModule({
      imports: [VideosModule, VideoWorkerModule],
    })
      .overrideProvider(getQueueToken(VIDEO_PROCESSING_QUEUE))
      .useValue(queue)
      .compile();
    await queue.pause();
    const config = app.get(ConfigService);
    config.set('VIDEO_RECONCILE_INTERVAL_MS', '3600000');
    config.set('VIDEO_MULTIPART_TTL_MS', '7200000');
    config.set('VIDEO_DRAFT_TTL_MS', '14400000');
    await app.init();
    await app.get(VideoReconciliationService).onApplicationBootstrap();
    expect(await queue.getJobSchedulersCount()).toBe(1);
    await queue.resume();
  });
  afterAll(async () => {
    await app?.close();
    await events.close();
    await queue.obliterate({ force: true });
    await queue.close();
  });

  async function reconcile() {
    const job = await queue.add(RECONCILE_JOB, {
      kind: 'reconcile-uploads',
      triggeredAt: new Date().toISOString(),
    });
    await job.waitUntilFinished(events, 30000);
  }

  it('registers one recurring job across restarts', async () => {
    expect(await queue.getJobScheduler(RECONCILE_JOB)).toMatchObject({
      name: RECONCILE_JOB,
      every: 3600000,
    });
    await reconcile();
  });

  it.each([3, 5])('cleans a draft aged %i hours', async (hours) => {
    const { draft, owner, cleanup } = await createUploadFixture(app);
    const videos = app.get(DataSource).getRepository(Video);
    const storage = app.get(StorageService);
    const lifecycle = app.get(UploadLifecycleService);
    const read = () => videos.findOneByOrFail({ id: draft.id });
    const age = (h: number) =>
      videos.update(draft.id, {
        created_at: new Date(Date.now() - h * 3600000),
      });
    try {
      await reconcile();
      expect((await read()).multipart_upload_id).toBe(draft.upload_id);
      await age(hours);
      await reconcile();
      await expect(
        storage.listParts(draft.object_key, draft.upload_id),
      ).rejects.toMatchObject({ name: 'NoSuchUpload' });
      if (hours === 3) {
        expect(await read()).toMatchObject({
          status: VideoStatus.DRAFT,
          multipart_upload_id: null,
        });
        await expect(
          lifecycle.listParts(draft.id, owner.id),
        ).rejects.toBeInstanceOf(InvalidUploadStateException);
        await storage.putObject(
          draft.object_key,
          Buffer.from('orphan'),
          'video/mp4',
        );
        await age(5);
        await reconcile();
        await expect(
          storage.headObject(draft.object_key),
        ).rejects.toMatchObject({ $metadata: { httpStatusCode: 404 } });
      }
      const expired = await read();
      expect(expired).toMatchObject({
        status: VideoStatus.ERROR,
        failure_category: 'UPLOAD_EXPIRED',
        multipart_upload_id: null,
      });
      await reconcile();
      expect(await read()).toEqual(expired);
    } finally {
      await cleanup();
      await storage.deleteObject(draft.object_key);
    }
  });

  it('preserves canceled uploads', async () => {
    const { draft, owner, cleanup } = await createUploadFixture(app);
    const videos = app.get(DataSource).getRepository(Video);
    try {
      await app.get(UploadLifecycleService).cancel(draft.id, owner.id);
      await videos.update(draft.id, { created_at: new Date(0) });
      await reconcile();
      expect(await videos.findOneByOrFail({ id: draft.id })).toMatchObject({
        status: VideoStatus.ERROR,
        failure_category: 'UPLOAD_CANCELED',
      });
    } finally {
      await cleanup();
    }
  });

  it('isolates a bad key and recovers a missing job exactly once', async () => {
    const { draft, cleanup } = await createUploadFixture(app);
    const videos = app.get(DataSource).getRepository(Video);
    const storage = app.get(StorageService);
    const id = 'ffffffff' + randomUUID().slice(8);
    const key = `videos/${id}/source`;
    try {
      const source = execFileSync('ffmpeg', [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=s=160x90:r=10:d=1',
        '-c:v',
        'mpeg4',
        '-movflags',
        'frag_keyframe+empty_moov',
        '-f',
        'mp4',
        'pipe:1',
      ]);
      await storage.putObject(key, source, 'video/mp4');
      await videos.save({
        ...(await videos.findOneByOrFail({ id: draft.id })),
        id,
        object_key: key,
        status: VideoStatus.PROCESSING,
        size_bytes: String(source.length),
        multipart_upload_id: null,
        upload_completed_at: new Date(),
      });
      await videos.update(draft.id, {
        object_key: '',
        created_at: new Date(0),
      });
      await expect(reconcile()).rejects.toThrow('RECONCILIATION_INCOMPLETE');
      const job = await queue.getJob(id);
      if (!job) throw new Error('Missing recovery job');
      expect(job.name).toBe('video.process');
      await job.waitUntilFinished(events, 30000);
      expect((await videos.findOneByOrFail({ id })).status).toBe(
        VideoStatus.READY,
      );
      await videos.update(draft.id, { object_key: draft.object_key });
      await reconcile();
      expect(
        (await videos.findOneByOrFail({ id: draft.id })).failure_category,
      ).toBe('UPLOAD_EXPIRED');
      expect(
        (await queue.getCompleted()).filter((j) => j.name === 'video.process'),
      ).toHaveLength(1);
    } finally {
      await cleanup();
      await storage.deleteObject(key);
      await storage.deleteObject(`videos/${id}/thumbnails/0.jpg`);
    }
  }, 60000);
});
