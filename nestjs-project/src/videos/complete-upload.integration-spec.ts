import { getQueueToken } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import request from 'supertest';
import { UploadPartsService } from './upload-parts.service';
import { VIDEO_PROCESSING_QUEUE } from './storage.constants';
import { ConfigModule } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Channel } from '../channels/entities/channel.entity';
import { createTestDataSource } from '../test/create-test-data-source';
import { createUploadFixture } from '../test/upload-lifecycle.fixture';
import { User } from '../users/entities/user.entity';
import { StorageService } from './storage.service';
import { CompleteUploadService } from './complete-upload.service';
import { Video, VideoStatus } from './video.entity';
import { VideosModule } from './videos.module';

describe('CompleteUploadService (integration)', () => {
  let module: TestingModule;

  beforeAll(async () => {
    module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true }),
        TypeOrmModule.forRoot(
          createTestDataSource([User, Channel, Video]).options,
        ),
        VideosModule,
      ],
    }).compile();
    await module.init();
  });

  afterAll(async () => {
    await module.close();
  });

  it('verifies the signed uploads and enqueues once across concurrent completions', async () => {
    const fixture = await createUploadFixture(module);
    const { draft, owner } = fixture;
    const storage = module.get(StorageService);
    const queue = module.get<Queue>(getQueueToken(VIDEO_PROCESSING_QUEUE));
    const service = module.get(CompleteUploadService);
    try {
      const urls = await module
        .get(UploadPartsService)
        .createPartUrls(draft.id, owner.id, [1, 2]);
      const parts = await Promise.all(
        urls.map(async ({ part_number, url }) => {
          const signed = new URL(url);
          const result = await request('http://minio:9000')
            .put(signed.pathname + signed.search)
            .set('Host', signed.host)
            .set('Content-Type', 'application/octet-stream')
            .send(Buffer.alloc((part_number === 1 ? 5 : 1) * 1024 * 1024))
            .expect(200);
          const etag: unknown = result.headers.etag;
          if (typeof etag !== 'string') throw new Error('Missing MinIO ETag');
          return { part_number, etag };
        }),
      );
      const complete = () => service.complete(draft.id, owner.id, parts);
      const results = await Promise.all([complete(), complete()]);
      expect(results[0]).toEqual(results[1]);
      expect((await storage.headObject(draft.object_key)).ContentLength).toBe(
        6 * 1024 * 1024,
      );
      expect(
        await module
          .get(DataSource)
          .getRepository(Video)
          .findOneByOrFail({ id: draft.id }),
      ).toMatchObject({
        status: VideoStatus.PROCESSING,
        upload_completed_at: expect.any(Date) as unknown,
        multipart_upload_id: null,
      });
      expect(await queue.getJob(draft.id)).toMatchObject({
        id: draft.id,
        name: 'video.process',
        data: {
          videoId: draft.id,
          objectKey: draft.object_key,
          thumbnailPrefix: `videos/${draft.id}/thumbnails/`,
        },
      });
      const jobs = await queue.getJobs();
      expect(
        jobs.filter(
          (j) => (j.data as { videoId: string }).videoId === draft.id,
        ),
      ).toHaveLength(1);
    } finally {
      await queue.remove(draft.id);
      await storage.deleteObject(draft.object_key);
      await fixture.cleanup();
    }
  }, 30000);
});
