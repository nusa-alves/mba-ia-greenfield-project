import { request as httpRequest } from 'node:http';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { App } from 'supertest/types';
import request from 'supertest';
import { DataSource, Repository } from 'typeorm';
import { ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';
import { AppModule } from '../src/app.module';
import { Channel } from '../src/channels/entities/channel.entity';
import { DomainExceptionFilter } from '../src/common/filters/domain-exception.filter';
import { UnauthorizedExceptionFilter } from '../src/common/filters/unauthorized-exception.filter';
import { ValidationExceptionFilter } from '../src/common/filters/validation-exception.filter';
import { User } from '../src/users/entities/user.entity';
import { StorageService } from '../src/videos/storage.service';
import { UploadPartsService } from '../src/videos/upload-parts.service';
import { Video, VideoStatus } from '../src/videos/video.entity';
import { VideosService } from '../src/videos/videos.service';

const BROWSER_ORIGIN = 'http://localhost:3000';
const MULTIPART_PART_SIZE_BYTES = 5 * 1024 * 1024;

interface UploadFixture {
  videoId: string;
  uploadId: string;
  objectKey: string;
  ownerId: string;
  token: string;
}

interface UploadPartsResponse {
  parts: Array<{
    part_number: number;
    url: string;
    expires_in: number;
  }>;
}

interface ApiErrorResponse {
  error: string;
}

describe('POST /videos/:videoId/uploads/parts (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let users: Repository<User>;
  let channels: Repository<Channel>;
  let videos: Repository<Video>;
  let jwt: JwtService;
  let storage: StorageService;
  let uploadParts: UploadPartsService;
  let videosService: VideosService;
  let throttlerStorage: ThrottlerStorageService;
  let openUploads: Array<{ objectKey: string; uploadId: string }> = [];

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
    uploadParts = module.get(UploadPartsService);
    videosService = module.get(VideosService);
    throttlerStorage = module.get<ThrottlerStorageService>(ThrottlerStorage);
  }, 300000);

  afterAll(async () => {
    for (const upload of openUploads) {
      await storage.abortMultipartUpload(upload.objectKey, upload.uploadId);
    }
    if (app) await app.close();
  });

  beforeEach(async () => {
    for (const upload of openUploads) {
      await storage.abortMultipartUpload(upload.objectKey, upload.uploadId);
    }
    openUploads = [];
    await dataSource.query('DELETE FROM "videos"');
    await dataSource.query('DELETE FROM "channels"');
    await dataSource.query('DELETE FROM "users"');
    throttlerStorage.storage.clear();
  });

  async function createChannel(email: string): Promise<{
    channel: Channel;
    user: User;
    token: string;
  }> {
    const user = await users.save(users.create({ email, password: 'hashed' }));
    const channel = await channels.save(
      channels.create({
        name: 'Parts E2E Channel',
        nickname: `parts-${user.id.slice(0, 8)}`,
        user_id: user.id,
      }),
    );
    return {
      channel,
      user,
      token: await jwt.signAsync({ sub: user.id, email: user.email }),
    };
  }

  async function createActiveUpload(
    email: string,
    sizeBytes = 6 * 1024 * 1024,
  ): Promise<UploadFixture> {
    const { channel, user, token } = await createChannel(email);
    const draft = await videosService.startUpload(channel.id, user.id, {
      original_filename: 'parts.mp4',
      content_type: 'video/mp4',
      size_bytes: sizeBytes,
    });
    openUploads.push({
      objectKey: draft.object_key,
      uploadId: draft.upload_id,
    });
    return {
      videoId: draft.id,
      uploadId: draft.upload_id,
      objectKey: draft.object_key,
      ownerId: user.id,
      token,
    };
  }

  async function createInactiveVideo(
    email: string,
    status: VideoStatus,
    failureCategory: string | null = null,
  ): Promise<{ videoId: string; token: string }> {
    const { channel, user, token } = await createChannel(email);
    const video = await videos.save(
      videos.create({
        title: 'inactive.mp4',
        channel_id: channel.id,
        original_filename: 'inactive.mp4',
        content_type: 'video/mp4',
        size_bytes: '1024',
        object_key: `videos/${user.id}/source`,
        multipart_upload_id: null,
        status,
        failure_category: failureCategory,
      }),
    );
    return { videoId: video.id, token };
  }

  function putSignedPart(
    signedUrl: string,
    body: Buffer,
  ): Promise<{
    statusCode: number | undefined;
    headers: Record<string, string | string[] | undefined>;
  }> {
    const url = new URL(signedUrl);
    return new Promise((resolve, reject) => {
      const req = httpRequest(
        {
          hostname: 'minio',
          port: 9000,
          method: 'PUT',
          path: `${url.pathname}${url.search}`,
          headers: {
            Host: url.host,
            Origin: BROWSER_ORIGIN,
            'Content-Length': body.length,
          },
        },
        (res) => {
          res.resume();
          res.on('end', () =>
            resolve({ statusCode: res.statusCode, headers: res.headers }),
          );
        },
      );
      req.on('error', reject);
      req.end(body);
    });
  }

  it('returns one public signed URL per requested part number', async () => {
    const upload = await createActiveUpload('parts-owner@example.com');
    const stringMatcher = expect.any(String) as unknown as string;
    const response = await request(app.getHttpServer())
      .post(`/videos/${upload.videoId}/uploads/parts`)
      .set('Authorization', `Bearer ${upload.token}`)
      .send({ part_numbers: [1, 2] })
      .expect(200);
    const uploadPartsResponse = response.body as UploadPartsResponse;

    expect(uploadPartsResponse.parts).toHaveLength(2);
    expect(uploadPartsResponse.parts).toEqual([
      {
        part_number: 1,
        url: stringMatcher,
        expires_in: 900,
      },
      {
        part_number: 2,
        url: stringMatcher,
        expires_in: 900,
      },
    ]);
    expect(new URL(uploadPartsResponse.parts[0].url).host).toBe(
      new URL(process.env.MINIO_ENDPOINT_PUBLIC ?? 'http://localhost:9000')
        .host,
    );
  }, 20000);

  it('uploads a part to MinIO and exposes its ETag through CORS', async () => {
    const upload = await createActiveUpload('parts-etag@example.com');
    const [part] = await uploadParts.createPartUrls(
      upload.videoId,
      upload.ownerId,
      [1],
    );
    const response = await putSignedPart(
      part.url,
      Buffer.alloc(MULTIPART_PART_SIZE_BYTES, 0x61),
    );

    expect(response.statusCode).toBe(200);
    expect(response.headers.etag).toBeTruthy();
    expect(['*', BROWSER_ORIGIN]).toContain(
      response.headers['access-control-allow-origin'],
    );
    expect(
      response.headers['access-control-expose-headers']
        ?.toString()
        .toLowerCase(),
    ).toContain('etag');
    const storedParts = await storage.listParts(
      upload.objectKey,
      upload.uploadId,
    );
    expect(storedParts.Parts?.[0]?.ETag).toBe(response.headers.etag);
  }, 30000);

  it('rejects requests without an access token without signing a part URL', async () => {
    const upload = await createActiveUpload('parts-access@example.com');
    const signPart = jest.spyOn(storage, 'presignUploadPart');
    const endpoint = `/videos/${upload.videoId}/uploads/parts`;

    await request(app.getHttpServer())
      .post(endpoint)
      .send({ part_numbers: [1] })
      .expect(401)
      .expect(({ body }) =>
        expect((body as ApiErrorResponse).error).toBe('UNAUTHORIZED'),
      );

    expect(signPart).not.toHaveBeenCalled();
    signPart.mockRestore();
  }, 20000);

  it('rejects invalid part_numbers without signing any part URL', async () => {
    const upload = await createActiveUpload('parts-invalid@example.com');
    const signPart = jest.spyOn(storage, 'presignUploadPart');
    const endpoint = `/videos/${upload.videoId}/uploads/parts`;

    for (const partNumbers of [[], [1, 1], [0], [10_001], [1.5]]) {
      await request(app.getHttpServer())
        .post(endpoint)
        .set('Authorization', `Bearer ${upload.token}`)
        .send({ part_numbers: partNumbers })
        .expect(400)
        .expect(({ body }) =>
          expect((body as ApiErrorResponse).error).toBe('VALIDATION_ERROR'),
        );
    }

    expect(signPart).not.toHaveBeenCalled();
    expect(
      (await storage.listParts(upload.objectKey, upload.uploadId)).Parts ?? [],
    ).toEqual([]);
    signPart.mockRestore();
  }, 30000);

  it('rejects non-owned and inactive uploads', async () => {
    const upload = await createActiveUpload('parts-access@example.com');
    const other = await createChannel('parts-other@example.com');
    const endpoint = `/videos/${upload.videoId}/uploads/parts`;

    await request(app.getHttpServer())
      .post(endpoint)
      .set('Authorization', `Bearer ${other.token}`)
      .send({ part_numbers: [1] })
      .expect(403)
      .expect(({ body }) =>
        expect((body as ApiErrorResponse).error).toBe('VIDEO_NOT_OWNED'),
      );

    const inactive = await createInactiveVideo(
      'parts-no-multipart@example.com',
      VideoStatus.DRAFT,
    );
    await request(app.getHttpServer())
      .post(`/videos/${inactive.videoId}/uploads/parts`)
      .set('Authorization', `Bearer ${inactive.token}`)
      .send({ part_numbers: [1] })
      .expect(409)
      .expect(({ body }) =>
        expect((body as ApiErrorResponse).error).toBe('INVALID_UPLOAD_STATE'),
      );

    expect(
      (await storage.listParts(upload.objectKey, upload.uploadId)).Parts ?? [],
    ).toEqual([]);
  }, 30000);

  it('rejects canceled and expired videos with INVALID_UPLOAD_STATE', async () => {
    for (const [email, failureCategory] of [
      ['parts-canceled@example.com', 'UPLOAD_CANCELED'],
      ['parts-expired@example.com', 'UPLOAD_EXPIRED'],
    ]) {
      const video = await createInactiveVideo(
        email,
        VideoStatus.ERROR,
        failureCategory,
      );
      await request(app.getHttpServer())
        .post(`/videos/${video.videoId}/uploads/parts`)
        .set('Authorization', `Bearer ${video.token}`)
        .send({ part_numbers: [1] })
        .expect(409)
        .expect(({ body }) =>
          expect((body as ApiErrorResponse).error).toBe('INVALID_UPLOAD_STATE'),
        );
    }
  }, 20000);
});
