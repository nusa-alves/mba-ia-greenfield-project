import { DataSource, Repository } from 'typeorm';
import { RefreshToken } from '../auth/entities/refresh-token.entity';
import { VerificationToken } from '../auth/entities/verification-token.entity';
import { Channel } from '../channels/entities/channel.entity';
import {
  cleanAllTables,
  createTestDataSource,
} from '../test/create-test-data-source';
import { User } from '../users/entities/user.entity';
import { Video, VideoStatus } from './video.entity';

const ALL_ENTITIES = [User, Channel, RefreshToken, VerificationToken, Video];

describe('Video entity (integration)', () => {
  let dataSource: DataSource;
  let userRepository: Repository<User>;
  let channelRepository: Repository<Channel>;
  let videoRepository: Repository<Video>;

  beforeAll(async () => {
    dataSource = createTestDataSource(ALL_ENTITIES);
    await dataSource.initialize();
    userRepository = dataSource.getRepository(User);
    channelRepository = dataSource.getRepository(Channel);
    videoRepository = dataSource.getRepository(Video);
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  beforeEach(async () => {
    await videoRepository.clear();
    await cleanAllTables(dataSource);
  });

  let userCounter = 0;
  async function createChannel(): Promise<Channel> {
    const user = await userRepository.save(
      userRepository.create({
        email: `video_user_${++userCounter}@example.com`,
        password: 'hashed',
      }),
    );

    return channelRepository.save(
      channelRepository.create({
        name: 'Video Channel',
        nickname: `video_channel_${userCounter}`,
        user_id: user.id,
      }),
    );
  }

  function createVideo(
    channel: Channel,
    overrides: Partial<Video> = {},
  ): Video {
    return videoRepository.create({
      title: 'sample.mp4',
      channel_id: channel.id,
      original_filename: 'sample.mp4',
      content_type: 'video/mp4',
      size_bytes: '1024',
      object_key: `videos/${channel.id}/source`,
      ...overrides,
    });
  }

  it('generates a stable UUID, initializes draft status, and loads its channel relation', async () => {
    const channel = await createChannel();
    const saved = await videoRepository.save(createVideo(channel));
    const loaded = await videoRepository.findOneOrFail({
      where: { id: saved.id },
      relations: { channel: true },
    });

    expect(saved.id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(loaded.status).toBe(VideoStatus.DRAFT);
    expect(loaded.channel.id).toBe(channel.id);
    expect(loaded.created_at).toBeInstanceOf(Date);
    expect(loaded.updated_at).toBeInstanceOf(Date);
  });

  it('requires an existing channel', async () => {
    await expect(
      videoRepository.save(
        videoRepository.create({
          title: 'orphan.mp4',
          channel_id: 'c13e1e7e-5a9d-4a2e-9bf4-12a1374fc0d7',
          original_filename: 'orphan.mp4',
          content_type: 'video/mp4',
          size_bytes: '1024',
          object_key: 'videos/orphan/source',
        }),
      ),
    ).rejects.toThrow();
  });

  it('requires a title', async () => {
    const channel = await createChannel();
    const video = createVideo(channel);
    video.title = null as unknown as string;

    await expect(videoRepository.save(video)).rejects.toThrow();
  });

  it('rejects zero or negative file sizes', async () => {
    const channel = await createChannel();

    await expect(
      videoRepository.save(createVideo(channel, { size_bytes: '0' })),
    ).rejects.toThrow();
    await expect(
      videoRepository.save(createVideo(channel, { size_bytes: '-1' })),
    ).rejects.toThrow();
  });
});
