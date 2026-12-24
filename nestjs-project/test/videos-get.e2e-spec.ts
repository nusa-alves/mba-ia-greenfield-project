import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';
import request from 'supertest';
import type { App } from 'supertest/types';
import { DataSource, Repository } from 'typeorm';
import { AppModule } from '../src/app.module';
import { DomainExceptionFilter } from '../src/common/filters/domain-exception.filter';
import { UnauthorizedExceptionFilter } from '../src/common/filters/unauthorized-exception.filter';
import { ValidationExceptionFilter } from '../src/common/filters/validation-exception.filter';
import {
  createUploadFixture,
  type UploadFixture,
} from '../src/test/upload-lifecycle.fixture';
import { StorageService } from '../src/videos/storage.service';
import { Video, VideoStatus } from '../src/videos/video.entity';

describe('videos-get', () => {
  let app: INestApplication<App>;
  let videos: Repository<Video>;
  let fixture: UploadFixture;
  let path: string;
  let auth: string;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(
      new DomainExceptionFilter(),
      new ValidationExceptionFilter(),
      new UnauthorizedExceptionFilter(),
    );
    await app.init();
    videos = app.get(DataSource).getRepository(Video);
  }, 300000);

  beforeEach(async () => {
    app.get<ThrottlerStorageService>(ThrottlerStorage).storage.clear();
    fixture = await createUploadFixture(app);
    path = `/videos/${fixture.draft.id}`;
    const { id, email } = fixture.owner;
    auth = `Bearer ${await app.get(JwtService).signAsync({ sub: id, email })}`;
  });

  afterEach(async () => {
    await fixture.cleanup();
  });
  afterAll(async () => {
    await app.close();
  });

  it.each(Object.values(VideoStatus))(
    'returns the owner contract in %s',
    async (status) => {
      const { id } = fixture.draft;
      const ready = status === VideoStatus.READY;
      const key = ready ? `videos/${id}/thumbnails/0.jpg` : null;
      const storage = app.get(StorageService);
      try {
        if (key)
          await storage.putObject(
            key,
            Buffer.from([255, 216, 255, 217]),
            'image/jpeg',
          );
        await videos.update(id, {
          status,
          thumbnail_object_key: key,
          source_metadata: ready ? { codec: 'h264' } : null,
          duration_seconds: ready ? 15 : null,
          failure_category:
            status === VideoStatus.ERROR ? 'PROCESSING_FAILED' : null,
        });
        const saved = await videos.findOneByOrFail({ id });
        const response = await request(app.getHttpServer())
          .get(path)
          .set('Authorization', auth)
          .expect(200);
        expect(response.body).toEqual({
          id,
          title: saved.title,
          channel_id: saved.channel_id,
          original_filename: saved.original_filename,
          content_type: saved.content_type,
          size_bytes: Number(saved.size_bytes),
          status,
          duration_seconds: saved.duration_seconds,
          source_metadata: saved.source_metadata,
          thumbnail_url: ready
            ? (expect.stringContaining('X-Amz-Signature=') as unknown)
            : null,
          failure_category: saved.failure_category,
          created_at: saved.created_at.toISOString(),
          updated_at: saved.updated_at.toISOString(),
        });
      } finally {
        if (key) await storage.deleteObject(key);
      }
    },
  );
  it('requires authentication', async () => {
    await request(app.getHttpServer()).get(path).expect(401);
  });
  it('denies another user', async () => {
    const token = await app
      .get(JwtService)
      .signAsync({ sub: randomUUID(), email: 'other@example.com' });
    const res = await request(app.getHttpServer())
      .get(path)
      .set('Authorization', 'Bearer ' + token)
      .expect(403);
    expect(res.body).toMatchObject({ error: 'VIDEO_NOT_OWNED' });
  });
  it('returns 404 for a missing video', async () => {
    const res = await request(app.getHttpServer())
      .get('/videos/' + randomUUID())
      .set('Authorization', auth)
      .expect(404);
    expect(res.body).toMatchObject({ error: 'VIDEO_NOT_FOUND' });
  });
  it('rejects invalid UUIDs', async () => {
    const res = await request(app.getHttpServer())
      .get('/videos/invalid')
      .set('Authorization', auth)
      .expect(400);
    expect(res.body).toMatchObject({ error: 'VALIDATION_ERROR' });
  });
});
