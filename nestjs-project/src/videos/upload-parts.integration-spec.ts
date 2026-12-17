import { request as httpRequest } from 'node:http';
import { randomUUID } from 'node:crypto';
import { Test, TestingModule } from '@nestjs/testing';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Channel } from '../channels/entities/channel.entity';
import { User } from '../users/entities/user.entity';
import { createTestDataSource } from '../test/create-test-data-source';
import { StorageModule } from './storage.module';
import { StorageService } from './storage.service';
import { UploadPartsService } from './upload-parts.service';
import { Video, VideoStatus } from './video.entity';

const ENTITIES = [User, Channel, Video];
const ORIGIN = 'http://localhost:3000';

describe('UploadPartsService (integration)', () => {
  let module: TestingModule;
  let dataSource: DataSource;
  let users: Repository<User>;
  let channels: Repository<Channel>;
  let videos: Repository<Video>;
  let service: UploadPartsService;
  let storage: StorageService;

  beforeAll(async () => {
    module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true }),
        StorageModule,
        TypeOrmModule.forRoot(createTestDataSource(ENTITIES).options),
        TypeOrmModule.forFeature([Video]),
      ],
      providers: [UploadPartsService],
    }).compile();
    await module.init();
    dataSource = module.get(DataSource);
    users = dataSource.getRepository(User);
    channels = dataSource.getRepository(Channel);
    videos = dataSource.getRepository(Video);
    service = module.get(UploadPartsService);
    storage = module.get(StorageService);
  }, 30000);

  afterAll(async () => {
    await module.close();
  });

  beforeEach(async () => {
    await dataSource.query('DELETE FROM "videos"');
    await dataSource.query('DELETE FROM "channels"');
    await dataSource.query('DELETE FROM "users"');
  });

  it('uploads a signed part and exposes its ETag through MinIO CORS', async () => {
    const user = await users.save(
      users.create({
        email: `${randomUUID()}@example.com`,
        password: 'hashed',
      }),
    );
    const channel = await channels.save(
      channels.create({
        name: 'Parts Integration',
        nickname: `parts-${randomUUID().slice(0, 8)}`,
        user_id: user.id,
      }),
    );
    const objectKey = `videos/${randomUUID()}/source`;
    const uploadId = await storage.createMultipartUpload(
      objectKey,
      'video/mp4',
    );
    const video = await videos.save(
      videos.create({
        title: 'parts.mp4',
        channel_id: channel.id,
        original_filename: 'parts.mp4',
        content_type: 'video/mp4',
        size_bytes: String(6 * 1024 * 1024),
        object_key: objectKey,
        multipart_upload_id: uploadId,
        status: VideoStatus.DRAFT,
      }),
    );
    const [part] = await service.createPartUrls(video.id, user.id, [1]);
    const signedUrl = new URL(part.url);
    const body = Buffer.alloc(5 * 1024 * 1024, 0x61);

    try {
      const response = await new Promise<{
        statusCode: number | undefined;
        headers: Record<string, string | string[] | undefined>;
      }>((resolve, reject) => {
        const req = httpRequest(
          {
            hostname: 'minio',
            port: 9000,
            method: 'PUT',
            path: `${signedUrl.pathname}${signedUrl.search}`,
            headers: {
              Host: signedUrl.host,
              Origin: ORIGIN,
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

      expect(response.statusCode).toBe(200);
      expect(response.headers.etag).toBeTruthy();
      expect(['*', ORIGIN]).toContain(
        response.headers['access-control-allow-origin'],
      );
      expect(
        response.headers['access-control-expose-headers']
          ?.toString()
          .toLowerCase(),
      ).toContain('etag');
    } finally {
      await storage.abortMultipartUpload(objectKey, uploadId);
    }
  }, 30000);
});
