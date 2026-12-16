import { Repository } from 'typeorm';
import { ChannelsService } from '../channels/channels.service';
import { Channel } from '../channels/entities/channel.entity';
import { StorageService } from './storage.service';
import { Video, VideoStatus } from './video.entity';
import { VideosService } from './videos.service';

describe('VideosService', () => {
  let service: VideosService;
  let videos: {
    create: jest.Mock<Video, [value: unknown]>;
    save: jest.Mock<Promise<Video>, [entity: Video]>;
  };
  let channels: jest.Mocked<Pick<ChannelsService, 'findById'>>;
  let storage: jest.Mocked<
    Pick<StorageService, 'createMultipartUpload' | 'abortMultipartUpload'>
  >;

  const channel = { id: 'channel-id', user_id: 'owner-id' } as Channel;
  const input = {
    original_filename: 'source.mp4',
    content_type: 'video/mp4',
    size_bytes: 1024,
  };

  beforeEach(() => {
    videos = {
      create: jest.fn<Video, [value: unknown]>((value) => value as Video),
      save: jest
        .fn<Promise<Video>, [entity: Video]>()
        .mockResolvedValue({} as Video),
    };
    channels = { findById: jest.fn().mockResolvedValue(channel) };
    storage = {
      createMultipartUpload: jest.fn().mockResolvedValue('upload-id'),
      abortMultipartUpload: jest.fn().mockResolvedValue(undefined),
    };
    service = new VideosService(
      videos as unknown as Repository<Video>,
      channels as unknown as ChannelsService,
      storage as unknown as StorageService,
      { maxSizeBytes: 10_000_000_000 },
    );
  });

  it('creates a draft and chooses a part size within multipart limits', async () => {
    const result = await service.startUpload('channel-id', 'owner-id', {
      ...input,
      size_bytes: 10_000_000_000,
    });

    expect(result).toMatchObject({
      status: VideoStatus.DRAFT,
      upload_id: 'upload-id',
      part_size_bytes: 5 * 1024 * 1024,
    });
    expect(result.part_size_bytes).toBeGreaterThanOrEqual(5 * 1024 * 1024);
    expect(result.object_key).toBe(`videos/${result.id}/source`);
    expect(videos.create).toHaveBeenCalledWith(
      expect.objectContaining({
        id: result.id,
        title: input.original_filename,
        channel_id: channel.id,
        multipart_upload_id: 'upload-id',
      }),
    );
  });

  it('rejects oversized and non-video files before opening multipart storage', async () => {
    await expect(
      service.startUpload('channel-id', 'owner-id', {
        ...input,
        size_bytes: 10_000_000_001,
      }),
    ).rejects.toMatchObject({ errorCode: 'VIDEO_TOO_LARGE', httpStatus: 413 });
    await expect(
      service.startUpload('channel-id', 'owner-id', {
        ...input,
        content_type: 'application/pdf',
      }),
    ).rejects.toMatchObject({ errorCode: 'VALIDATION_ERROR', httpStatus: 400 });
    expect(storage.createMultipartUpload).not.toHaveBeenCalled();
  });

  it('rejects missing or unowned channels before opening multipart storage', async () => {
    channels.findById.mockResolvedValueOnce(null);
    await expect(
      service.startUpload('missing', 'owner-id', input),
    ).rejects.toMatchObject({ errorCode: 'CHANNEL_NOT_FOUND' });

    await expect(
      service.startUpload('channel-id', 'other-user', input),
    ).rejects.toMatchObject({ errorCode: 'CHANNEL_NOT_OWNED' });
    expect(storage.createMultipartUpload).not.toHaveBeenCalled();
  });

  it('aborts multipart storage when draft persistence fails', async () => {
    videos.save.mockRejectedValueOnce(new Error('database unavailable'));

    await expect(
      service.startUpload('channel-id', 'owner-id', input),
    ).rejects.toThrow('database unavailable');
    expect(storage.abortMultipartUpload).toHaveBeenCalledWith(
      expect.stringMatching(/^videos\/.+\/source$/),
      'upload-id',
    );
  });
});
