import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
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

describe('videos-delivery', () => {
  let app: INestApplication<App>;
  let videos: Repository<Video>;
  let fixture: UploadFixture;
  let path: string;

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
  });

  afterEach(async () => {
    await fixture.cleanup();
  });
  afterAll(async () => {
    await app.close();
  });

  it.each(['stream', 'download'])(
    'issues a public %s link for a ready video',
    async (mode) => {
      const storage = app.get(StorageService);
      const { draft } = fixture;
      try {
        await storage.putObject(
          draft.object_key,
          Buffer.from('fixture'),
          'video/mp4',
        );
        await videos.update(draft.id, { status: VideoStatus.READY });
        const result = await request(app.getHttpServer())
          .get(`${path}/${mode}`)
          .expect(200);
        expect(result.body).toEqual({
          url: expect.stringContaining('X-Amz-Signature=') as unknown,
          expires_in: 300,
        });
        const { url } = result.body as { url: string };
        const signed = new URL(url);
        expect(signed.searchParams.get('response-content-disposition')).toBe(
          mode === 'download' ? 'attachment; filename="resume.mp4"' : null,
        );
      } finally {
        await storage.deleteObject(draft.object_key);
      }
    },
  );
  it.each([VideoStatus.DRAFT, VideoStatus.PROCESSING, VideoStatus.ERROR])(
    'rejects %s on both routes',
    async (status) => {
      await videos.update(fixture.draft.id, { status });
      for (const mode of ['stream', 'download']) {
        const result = await request(app.getHttpServer())
          .get(`${path}/${mode}`)
          .expect(409);
        expect(result.body).toMatchObject({ error: 'VIDEO_NOT_READY' });
      }
    },
  );
  it.each(['stream', 'download'])(
    'distinguishes missing and invalid IDs for %s',
    async (mode) => {
      const api = request(app.getHttpServer());
      const missing = await api
        .get(`/videos/${randomUUID()}/${mode}`)
        .expect(404);
      expect(missing.body).toMatchObject({ error: 'VIDEO_NOT_FOUND' });
      const invalid = await api.get(`/videos/invalid/${mode}`).expect(400);
      expect(invalid.body).toMatchObject({ error: 'VALIDATION_ERROR' });
    },
  );
});
