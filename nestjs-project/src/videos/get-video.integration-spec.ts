import { randomUUID } from 'node:crypto';
import request from 'supertest';
import storageConfig from '../config/storage.config';
import {
  VideoNotFoundException,
  VideoNotOwnedException,
} from './videos.exceptions';
import { ConfigModule } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Channel } from '../channels/entities/channel.entity';
import { createTestDataSource } from '../test/create-test-data-source';
import { createUploadFixture } from '../test/upload-lifecycle.fixture';
import { User } from '../users/entities/user.entity';
import { StorageService } from './storage.service';
import { GetVideoService } from './get-video.service';
import { Video, VideoStatus } from './video.entity';
import { VideosModule } from './videos.module';

describe('GetVideoService (integration)', () => {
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

  it.each(Object.values(VideoStatus))(
    'returns persisted fields in %s',
    async (status) => {
      const fixture = await createUploadFixture(module);
      const { draft, owner } = fixture;
      const videos = module.get(DataSource).getRepository(Video);
      const storage = module.get(StorageService);
      const ready = status === VideoStatus.READY;
      const thumbnail = ready ? `videos/${draft.id}/thumbnails/0.jpg` : null;
      const metadata = ready
        ? { width: 160, height: 90, codec: 'mpeg4' }
        : null;
      const failure = status === VideoStatus.ERROR ? 'INVALID_VIDEO' : null;
      const bytes = Buffer.from([255, 216, 255, 217]);
      try {
        if (thumbnail) await storage.putObject(thumbnail, bytes, 'image/jpeg');
        await videos.update(draft.id, {
          title: 'Persisted title',
          status,
          size_bytes: '10000000000',
          duration_seconds: ready ? 12 : null,
          source_metadata: metadata,
          thumbnail_object_key: thumbnail,
          failure_category: failure,
        });
        const saved = await videos.findOneByOrFail({ id: draft.id });
        const result = await module
          .get(GetVideoService)
          .getVideo(draft.id, owner.id);
        expect(result).toEqual({
          id: draft.id,
          title: 'Persisted title',
          channel_id: saved.channel_id,
          original_filename: saved.original_filename,
          content_type: saved.content_type,
          size_bytes: 10000000000,
          status,
          duration_seconds: ready ? 12 : null,
          source_metadata: metadata,
          thumbnail_url: ready ? (expect.any(String) as unknown) : null,
          failure_category: failure,
          created_at: saved.created_at.toISOString(),
          updated_at: saved.updated_at.toISOString(),
        });
        if (thumbnail) {
          const signed = new URL(result.thumbnail_url!);
          expect(signed.origin).toBe(
            new URL(storageConfig().publicEndpoint!).origin,
          );
          expect(signed.searchParams.get('X-Amz-Expires')).toBe('300');
          const response = await request('http://minio:9000')
            .get(signed.pathname + signed.search)
            .set('Host', signed.host)
            .expect(200);
          expect(response.body).toEqual(bytes);
        }
      } finally {
        if (thumbnail) await storage.deleteObject(thumbnail);
        await fixture.cleanup();
      }
    },
  );
  it('does not expose arbitrary failure text', async () => {
    const fixture = await createUploadFixture(module);
    try {
      await module
        .get(DataSource)
        .getRepository(Video)
        .update(fixture.draft.id, {
          status: VideoStatus.ERROR,
          failure_category: 'Error: private stack trace',
        });
      const video = await module
        .get(GetVideoService)
        .getVideo(fixture.draft.id, fixture.owner.id);
      expect(video.failure_category).toBeNull();
    } finally {
      await fixture.cleanup();
    }
  });
  it('distinguishes missing videos from videos owned by another user', async () => {
    const fixture = await createUploadFixture(module);
    const service = module.get(GetVideoService);
    try {
      await expect(
        service.getVideo(randomUUID(), fixture.owner.id),
      ).rejects.toBeInstanceOf(VideoNotFoundException);
      await expect(
        service.getVideo(fixture.draft.id, randomUUID()),
      ).rejects.toBeInstanceOf(VideoNotOwnedException);
    } finally {
      await fixture.cleanup();
    }
  });
});
