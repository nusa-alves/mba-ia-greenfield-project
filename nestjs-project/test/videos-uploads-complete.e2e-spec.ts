import { getQueueToken } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { UploadPartsService } from '../src/videos/upload-parts.service';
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
import { VIDEO_PROCESSING_QUEUE } from '../src/videos/storage.constants';
import { StorageService } from '../src/videos/storage.service';
import { Video, VideoStatus } from '../src/videos/video.entity';

describe('videos-uploads-complete', () => {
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
    path = `/videos/${fixture.draft.id}/uploads/complete`;
    const { id, email } = fixture.owner;
    auth = `Bearer ${await app.get(JwtService).signAsync({ sub: id, email })}`;
  });

  afterEach(async () => {
    await app
      .get<Queue>(getQueueToken(VIDEO_PROCESSING_QUEUE))
      .remove(fixture.draft.id);
    await app.get(StorageService).deleteObject(fixture.draft.object_key);
    await fixture.cleanup();
  });

  afterAll(async () => {
    await app.close();
  });

  const part = { part_number: 1, etag: '"wrong"' };
  function post(parts: unknown = [part], token = auth, url = path) {
    return request(app.getHttpServer())
      .post(url)
      .set('Authorization', token)
      .send({ parts });
  }

  it('returns 202 and reuses the processing job on repeat', async () => {
    const { draft, owner } = fixture;
    const urls = await app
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
    const expected = {
      id: draft.id,
      status: 'processing',
      message: 'Video upload completed; processing queued',
    };
    await post(parts).expect(202, expected);
    await post(parts).expect(202, expected);
    const queue = app.get<Queue>(getQueueToken(VIDEO_PROCESSING_QUEUE));
    expect(await queue.getJob(draft.id)).toMatchObject({
      id: draft.id,
      name: 'video.process',
      data: {
        videoId: draft.id,
        objectKey: draft.object_key,
        thumbnailPrefix: `videos/${draft.id}/thumbnails/`,
      },
    });
  }, 30000);

  it('requires authentication', async () => {
    await request(app.getHttpServer())
      .post(path)
      .send({ parts: [part] })
      .expect(401);
  });
  it('rejects malformed lists', async () => {
    for (const parts of [
      [],
      [part, part],
      [{ ...part, part_number: 2 }, part],
      [{ ...part, etag: ' ' }],
    ]) {
      expect((await post(parts).expect(400)).body).toMatchObject({
        error: 'VALIDATION_ERROR',
      });
    }
  });
  it('rejects another owner', async () => {
    const token = await app
      .get(JwtService)
      .signAsync({ sub: randomUUID(), email: 'other@example.com' });
    expect(
      (await post([part], 'Bearer ' + token).expect(403)).body,
    ).toMatchObject({ error: 'VIDEO_NOT_OWNED' });
  });
  it('rejects missing videos', async () => {
    expect(
      (
        await post(
          [part],
          auth,
          path.replace(fixture.draft.id, randomUUID()),
        ).expect(404)
      ).body,
    ).toMatchObject({ error: 'VIDEO_NOT_FOUND' });
  });
  it.each(['UPLOAD_CANCELED', 'UPLOAD_EXPIRED'])(
    'rejects %s',
    async (failure_category) => {
      await videos.update(fixture.draft.id, {
        status: VideoStatus.ERROR,
        failure_category,
        multipart_upload_id: null,
      });
      expect((await post().expect(409)).body).toMatchObject({
        error: 'INVALID_UPLOAD_STATE',
      });
    },
  );
  it('rejects a mismatched ETag and keeps the draft', async () => {
    await fixture.putPart(1, 6 * 1024 * 1024);
    expect((await post().expect(422)).body).toMatchObject({
      error: 'INVALID_MULTIPART_PARTS',
    });
    expect(
      await videos.findOneByOrFail({ id: fixture.draft.id }),
    ).toMatchObject({ status: VideoStatus.DRAFT, upload_completed_at: null });
  });
});
