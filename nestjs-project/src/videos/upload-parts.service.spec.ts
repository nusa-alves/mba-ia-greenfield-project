import { Repository } from 'typeorm';
import { StorageService } from './storage.service';
import { UploadPartsService } from './upload-parts.service';
import { Video, VideoStatus } from './video.entity';
import {
  InvalidPartNumbersException,
  InvalidUploadStateException,
  StorageUnavailableException,
  VideoNotFoundException,
  VideoNotOwnedException,
} from './videos.exceptions';

describe('UploadPartsService', () => {
  let service: UploadPartsService;
  let videos: jest.Mocked<Pick<Repository<Video>, 'findOne'>>;
  let storage: jest.Mocked<Pick<StorageService, 'presignUploadPart'>>;

  const draft = {
    id: 'video-id',
    size_bytes: '6291456',
    status: VideoStatus.DRAFT,
    multipart_upload_id: 'upload-id',
    object_key: 'videos/video-id/source',
    channel: { user_id: 'owner-id' },
  } as Video;

  beforeEach(() => {
    videos = { findOne: jest.fn().mockResolvedValue(draft) };
    storage = {
      presignUploadPart: jest
        .fn()
        .mockImplementation((_key, _uploadId, number) =>
          Promise.resolve(`signed-${number}`),
        ),
    };
    service = new UploadPartsService(
      videos as unknown as Repository<Video>,
      storage as unknown as StorageService,
    );
  });

  it('creates one public presigned URL per valid part number', async () => {
    await expect(
      service.createPartUrls('video-id', 'owner-id', [1, 2]),
    ).resolves.toEqual([
      { part_number: 1, url: 'signed-1', expires_in: 900 },
      { part_number: 2, url: 'signed-2', expires_in: 900 },
    ]);
    expect(storage.presignUploadPart).toHaveBeenNthCalledWith(
      1,
      draft.object_key,
      draft.multipart_upload_id,
      1,
      900,
    );
  });

  it('rejects duplicate, invalid, or out-of-range part numbers without signing URLs', async () => {
    await expect(
      service.createPartUrls('video-id', 'owner-id', [1, 1]),
    ).rejects.toBeInstanceOf(InvalidPartNumbersException);
    await expect(
      service.createPartUrls('video-id', 'owner-id', [0]),
    ).rejects.toBeInstanceOf(InvalidPartNumbersException);
    await expect(
      service.createPartUrls('video-id', 'owner-id', [3]),
    ).rejects.toBeInstanceOf(InvalidPartNumbersException);
    expect(storage.presignUploadPart).not.toHaveBeenCalled();
  });

  it('rejects missing and non-owned videos before signing URLs', async () => {
    videos.findOne.mockResolvedValueOnce(null);
    await expect(
      service.createPartUrls('missing', 'owner-id', [1]),
    ).rejects.toBeInstanceOf(VideoNotFoundException);
    await expect(
      service.createPartUrls('video-id', 'other-user', [1]),
    ).rejects.toBeInstanceOf(VideoNotOwnedException);
    expect(storage.presignUploadPart).not.toHaveBeenCalled();
  });

  it('rejects videos without an active draft multipart upload', async () => {
    videos.findOne.mockResolvedValueOnce({
      ...draft,
      status: VideoStatus.PROCESSING,
    } as Video);
    await expect(
      service.createPartUrls('video-id', 'owner-id', [1]),
    ).rejects.toBeInstanceOf(InvalidUploadStateException);

    videos.findOne.mockResolvedValueOnce({
      ...draft,
      multipart_upload_id: null,
    } as Video);
    await expect(
      service.createPartUrls('video-id', 'owner-id', [1]),
    ).rejects.toBeInstanceOf(InvalidUploadStateException);
    expect(storage.presignUploadPart).not.toHaveBeenCalled();
  });

  it('maps signing failures to STORAGE_UNAVAILABLE', async () => {
    storage.presignUploadPart.mockRejectedValueOnce(
      new Error('signing failed'),
    );
    await expect(
      service.createPartUrls('video-id', 'owner-id', [1]),
    ).rejects.toBeInstanceOf(StorageUnavailableException);
  });
});
