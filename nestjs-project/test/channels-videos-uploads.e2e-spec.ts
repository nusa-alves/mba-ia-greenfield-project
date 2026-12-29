import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource, Repository } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import { ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';
import { AppModule } from '../src/app.module';
import { Channel } from '../src/channels/entities/channel.entity';
import { DomainExceptionFilter } from '../src/common/filters/domain-exception.filter';
import { ValidationExceptionFilter } from '../src/common/filters/validation-exception.filter';
import { UnauthorizedExceptionFilter } from '../src/common/filters/unauthorized-exception.filter';
import { StorageService } from '../src/videos/storage.service';
import { Video } from '../src/videos/video.entity';
import { User } from '../src/users/entities/user.entity';

interface StartVideoUploadResponse {
  id: string;
  status: string;
  upload_id: string;
  part_size_bytes: number;
  object_key: string;
}

interface ApiErrorResponse {
  error: string;
}

describe('POST /channels/:channelId/videos/uploads (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let users: Repository<User>;
  let channels: Repository<Channel>;
  let videos: Repository<Video>;
  let jwt: JwtService;
  let storage: StorageService;
  let throttlerStorage: ThrottlerStorageService;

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
    dataSource = module.get(DataSource);
    users = dataSource.getRepository(User);
    channels = dataSource.getRepository(Channel);
    videos = dataSource.getRepository(Video);
    jwt = module.get(JwtService);
    storage = module.get(StorageService);
    throttlerStorage = module.get<ThrottlerStorageService>(ThrottlerStorage);
  }, 300000);

  afterAll(async () => {
    if (app) await app.close();
  });

  beforeEach(async () => {
    await dataSource.query('DELETE FROM "videos"');
    await dataSource.query('DELETE FROM "channels"');
    await dataSource.query('DELETE FROM "users"');
    throttlerStorage.storage.clear();
  });

  async function createChannel(
    email: string,
  ): Promise<{ channel: Channel; token: string }> {
    const user = await users.save(users.create({ email, password: 'hashed' }));
    const channel = await channels.save(
      channels.create({
        name: 'E2E Channel',
        nickname: `e2e-${user.id.slice(0, 8)}`,
        user_id: user.id,
      }),
    );
    return {
      channel,
      token: await jwt.signAsync({ sub: user.id, email: user.email }),
    };
  }

  it('creates a draft and returns its multipart upload details', async () => {
    const { channel, token } = await createChannel('upload-owner@example.com');
    const stringMatcher = expect.any(String) as unknown as string;
    const numberMatcher = expect.any(Number) as unknown as number;
    const objectKeyMatcher = expect.stringMatching(
      /^videos\/.+\/source$/,
    ) as unknown as string;
    const response = await request(app.getHttpServer())
      .post(`/channels/${channel.id}/videos/uploads`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        original_filename: 'clip.mp4',
        content_type: 'video/mp4',
        size_bytes: 2048,
      })
      .expect(201);
    const uploadResponse = response.body as StartVideoUploadResponse;

    expect(response.body).toMatchObject({
      id: stringMatcher,
      status: 'draft',
      upload_id: stringMatcher,
      part_size_bytes: numberMatcher,
      object_key: objectKeyMatcher,
    });
    const draft = await videos.findOneByOrFail({ id: uploadResponse.id });
    expect(draft).toMatchObject({
      title: 'clip.mp4',
      channel_id: channel.id,
      multipart_upload_id: uploadResponse.upload_id,
    });
    const parts = await storage.listParts(
      uploadResponse.object_key,
      uploadResponse.upload_id,
    );
    expect(parts.Parts ?? []).toEqual([]);
    await storage.abortMultipartUpload(
      uploadResponse.object_key,
      uploadResponse.upload_id,
    );
  }, 20000);

  it('rejects unowned, nonexistent, and oversized uploads without creating drafts', async () => {
    const { channel: ownedChannel, token } = await createChannel(
      'upload-owner-2@example.com',
    );
    const { channel: otherChannel } = await createChannel(
      'other-owner@example.com',
    );
    const body = {
      original_filename: 'clip.mp4',
      content_type: 'video/mp4',
      size_bytes: 2048,
    };

    await request(app.getHttpServer())
      .post(`/channels/${otherChannel.id}/videos/uploads`)
      .set('Authorization', `Bearer ${token}`)
      .send(body)
      .expect(403)
      .expect(({ body }) =>
        expect((body as ApiErrorResponse).error).toBe('CHANNEL_NOT_OWNED'),
      );
    await request(app.getHttpServer())
      .post('/channels/11111111-1111-4111-8111-111111111111/videos/uploads')
      .set('Authorization', `Bearer ${token}`)
      .send(body)
      .expect(404)
      .expect(({ body }) =>
        expect((body as ApiErrorResponse).error).toBe('CHANNEL_NOT_FOUND'),
      );
    await request(app.getHttpServer())
      .post(`/channels/${ownedChannel.id}/videos/uploads`)
      .set('Authorization', `Bearer ${token}`)
      .send({ ...body, size_bytes: 10_000_000_001 })
      .expect(413)
      .expect(({ body }) =>
        expect((body as ApiErrorResponse).error).toBe('VIDEO_TOO_LARGE'),
      );
    expect(await videos.count()).toBe(0);
  }, 20000);

  it('rejects requests without an access token with 401 UNAUTHORIZED and creates no draft', async () => {
    const { channel } = await createChannel(
      'upload-unauthenticated@example.com',
    );

    await request(app.getHttpServer())
      .post(`/channels/${channel.id}/videos/uploads`)
      .send({
        original_filename: 'clip.mp4',
        content_type: 'video/mp4',
        size_bytes: 2048,
      })
      .expect(401)
      .expect(({ body }) =>
        expect((body as ApiErrorResponse).error).toBe('UNAUTHORIZED'),
      );

    expect(await videos.count()).toBe(0);
  }, 20000);

  it('rejects invalid request bodies with 400 VALIDATION_ERROR and creates no draft', async () => {
    const { channel, token } = await createChannel(
      'upload-invalid-body@example.com',
    );
    const validBody = {
      original_filename: 'clip.mp4',
      content_type: 'video/mp4',
      size_bytes: 2048,
    };
    const invalidBodies = [
      {},
      { ...validBody, size_bytes: -1 },
      { ...validBody, size_bytes: 1.5 },
      { ...validBody, original_filename: '' },
      { ...validBody, original_filename: 'a'.repeat(256) },
    ];

    for (const body of invalidBodies) {
      await request(app.getHttpServer())
        .post(`/channels/${channel.id}/videos/uploads`)
        .set('Authorization', `Bearer ${token}`)
        .send(body)
        .expect(400)
        .expect(({ body }) =>
          expect((body as ApiErrorResponse).error).toBe('VALIDATION_ERROR'),
        );
    }

    expect(await videos.count()).toBe(0);
  }, 20000);
});
