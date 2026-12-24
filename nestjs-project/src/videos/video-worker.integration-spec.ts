import { S3Client, UploadPartCommand } from '@aws-sdk/client-s3';
import { getQueueToken } from '@nestjs/bullmq';
import { Test, type TestingModule } from '@nestjs/testing';
import { Queue, QueueEvents } from 'bullmq';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import storageConfig from '../config/storage.config';
import videoQueueConfig from '../config/video-queue.config';
import { createUploadFixture } from '../test/upload-lifecycle.fixture';
import { CompleteUploadService } from './complete-upload.service';
import { STORAGE_CLIENT, VIDEO_PROCESSING_QUEUE } from './storage.constants';
import { StorageService } from './storage.service';
import { Video, VideoStatus } from './video.entity';
import { VideoWorkerModule } from './video-worker.module';
import { VideosModule } from './videos.module';

describe('video.process', () => {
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
    await app.init();
  });
  afterAll(async () => {
    await app?.close();
    await events.close();
    await queue.obliterate({ force: true });
    await queue.close();
  });

  it.each([true, false])(
    'processes a completed upload (valid=%s)',
    async (valid) => {
      const body = valid
        ? execFileSync('ffmpeg', [
            '-v',
            'error',
            '-f',
            'lavfi',
            '-i',
            'color=c=blue:s=160x90:r=10:d=2',
            '-c:v',
            'mpeg4',
            '-movflags',
            'frag_keyframe+empty_moov',
            '-f',
            'mp4',
            'pipe:1',
          ])
        : Buffer.from('invalid video');
      const videos = app.get(DataSource).getRepository(Video);
      const storage = app.get(StorageService);
      const fixture = await createUploadFixture(app);
      const { draft, owner } = fixture;
      const key = `videos/${draft.id}/thumbnails/0.jpg`;
      try {
        await queue.pause();
        await videos.update(draft.id, { size_bytes: String(body.length) });
        const client = app.get<S3Client>(STORAGE_CLIENT.INTERNAL);
        const { ETag } = await client.send(
          new UploadPartCommand({
            Bucket: storageConfig().bucket,
            Key: draft.object_key,
            UploadId: draft.upload_id,
            PartNumber: 1,
            Body: body,
          }),
        );
        if (!ETag) throw new Error('Missing fixture ETag');
        await app
          .get(CompleteUploadService)
          .complete(draft.id, owner.id, [{ part_number: 1, etag: ETag }]);
        const read = () => videos.findOneByOrFail({ id: draft.id });
        expect((await read()).status).toBe(VideoStatus.PROCESSING);
        const job = await queue.getJob(draft.id);
        if (!job) throw new Error('Missing job');
        expect(job.opts).toMatchObject({
          attempts: 3,
          backoff: { type: 'exponential' },
        });
        await queue.resume();
        if (!valid) {
          await expect(job.waitUntilFinished(events, 30000)).rejects.toThrow(
            'INVALID_VIDEO',
          );
          expect(await read()).toMatchObject({
            status: VideoStatus.ERROR,
            failure_category: 'INVALID_VIDEO',
            thumbnail_object_key: null,
            source_metadata: null,
          });
          expect((await queue.getJob(draft.id))?.attemptsMade).toBe(1);
          return;
        }
        await job.waitUntilFinished(events, 30000);
        const ready = await read();
        expect(ready).toMatchObject({
          status: VideoStatus.READY,
          duration_seconds: 2,
          source_metadata: { width: 160, height: 90, codec: 'mpeg4' },
          thumbnail_object_key: key,
          failure_category: null,
        });
        expect(ready.processed_at).toBeInstanceOf(Date);
        const jpeg = await storage.getObject(key);
        expect((await jpeg.Body?.transformToByteArray())?.slice(0, 2)).toEqual(
          Uint8Array.of(255, 216),
        );
        const repeat = await queue.add(job.name, job.data);
        await repeat.waitUntilFinished(events, 30000);
        expect(await read()).toEqual(ready);
        expect((await storage.headObject(key)).ETag).toBe(jpeg.ETag);
      } finally {
        await queue.resume();
        await fixture.cleanup();
        await storage.deleteObject(draft.object_key);
        await storage.deleteObject(key);
      }
    },
  );
});
