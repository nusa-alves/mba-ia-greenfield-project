import { randomUUID } from 'node:crypto';
import { Test, TestingModule } from '@nestjs/testing';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { ChannelsService } from '../channels/channels.service';
import { Channel } from '../channels/entities/channel.entity';
import { User } from '../users/entities/user.entity';
import { createTestDataSource } from '../test/create-test-data-source';
import { StorageService } from './storage.service';
import { Video } from './video.entity';
import { VideosService } from './videos.service';
import videoUploadConfig from './video-upload.config';
import { StorageModule } from './storage.module';

const ENTITIES = [User, Channel, Video];

describe('VideosService (integration)', () => {
  let module: TestingModule;
  let dataSource: DataSource;
  let users: Repository<User>;
  let channels: Repository<Channel>;
  let videos: Repository<Video>;
  let service: VideosService;
  let storage: StorageService;

  beforeAll(async () => {
    module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, load: [videoUploadConfig] }),
        StorageModule,
        TypeOrmModule.forRoot(createTestDataSource(ENTITIES).options),
        TypeOrmModule.forFeature([Video, Channel]),
      ],
      providers: [VideosService, ChannelsService],
    }).compile();
    dataSource = module.get(DataSource);
    users = dataSource.getRepository(User);
    channels = dataSource.getRepository(Channel);
    videos = dataSource.getRepository(Video);
    service = module.get(VideosService);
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

  async function createChannel(): Promise<Channel> {
    const user = await users.save(
      users.create({
        email: `${randomUUID()}@example.com`,
        password: 'hashed',
      }),
    );
    return channels.save(
      channels.create({
        name: 'Upload Channel',
        nickname: `upload-${randomUUID().slice(0, 8)}`,
        user_id: user.id,
      }),
    );
  }

  it('persists a draft linked to its channel and initializes MinIO multipart', async () => {
    const channel = await createChannel();
    const result = await service.startUpload(channel.id, channel.user_id, {
      original_filename: 'movie.mp4',
      content_type: 'video/mp4',
      size_bytes: 1024,
    });

    const draft = await videos.findOneByOrFail({ id: result.id });
    expect(draft).toMatchObject({
      title: 'movie.mp4',
      channel_id: channel.id,
      multipart_upload_id: result.upload_id,
      object_key: result.object_key,
      status: 'draft',
    });
    const parts = await storage.listParts(result.object_key, result.upload_id);
    expect(parts.Parts ?? []).toEqual([]);

    await storage.abortMultipartUpload(result.object_key, result.upload_id);
  }, 20000);

  it('aborts the MinIO multipart upload when PostgreSQL persistence fails', async () => {
    const channel = await createChannel();
    const saveSpy = jest
      .spyOn(videos, 'save')
      .mockRejectedValueOnce(new Error('simulated persistence failure'));
    const abortSpy = jest.spyOn(storage, 'abortMultipartUpload');

    await expect(
      service.startUpload(channel.id, channel.user_id, {
        original_filename: 'failure.mp4',
        content_type: 'video/mp4',
        size_bytes: 1024,
      }),
    ).rejects.toThrow('simulated persistence failure');

    expect(abortSpy).toHaveBeenCalledWith(
      expect.stringMatching(/^videos\/.+\/source$/),
      expect.any(String),
    );
    expect(await videos.count()).toBe(0);
    saveSpy.mockRestore();
    abortSpy.mockRestore();
  }, 20000);
});
