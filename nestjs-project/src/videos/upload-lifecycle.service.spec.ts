import type { Repository } from 'typeorm';
import type { StorageService } from './storage.service';
import { UploadLifecycleService } from './upload-lifecycle.service';
import { Video, VideoStatus } from './video.entity';
import {
  InvalidUploadStateException,
  StorageUnavailableException,
  UploadCanceledException,
  UploadExpiredException,
  VideoNotFoundException,
  VideoNotOwnedException,
} from './videos.exceptions';

describe('UploadLifecycleService', () => {
  const draft = {
    id: 'video',
    channel: { user_id: 'owner' },
    status: VideoStatus.DRAFT,
    object_key: 'key',
    multipart_upload_id: 'upload',
  };
  const findOne = jest.fn();
  const update = jest.fn();
  const listParts = jest.fn();
  const abortMultipartUpload = jest.fn();
  const service = new UploadLifecycleService(
    { findOne, update } as unknown as Repository<Video>,
    { listParts, abortMultipartUpload } as unknown as StorageService,
  );

  beforeEach(() => {
    jest.resetAllMocks();
    findOne.mockResolvedValue(draft);
    update.mockResolvedValue({ affected: 1 });
  });

  it('maps and orders parts without changing their ETags', async () => {
    listParts.mockResolvedValue({
      Parts: [
        { PartNumber: 10, ETag: '"ten"', Size: 0 },
        { PartNumber: 2, ETag: '"two"', Size: 8 },
      ],
    });
    expect(await service.listParts('video', 'owner')).toEqual([
      { part_number: 2, etag: '"two"', size_bytes: 8 },
      { part_number: 10, etag: '"ten"', size_bytes: 0 },
    ]);
    expect(listParts).toHaveBeenCalledWith('key', 'upload');
  });

  it.each(['listParts', 'cancel'] as const)(
    'protects %s before accessing storage',
    async (operation) => {
      findOne.mockResolvedValueOnce(null);
      await expect(service[operation]('missing', 'owner')).rejects.toThrow(
        VideoNotFoundException,
      );
      await expect(service[operation]('video', 'other')).rejects.toThrow(
        VideoNotOwnedException,
      );
      findOne.mockResolvedValueOnce({
        ...draft,
        status: VideoStatus.PROCESSING,
      });
      await expect(service[operation]('video', 'owner')).rejects.toThrow(
        InvalidUploadStateException,
      );
      expect(listParts).not.toHaveBeenCalled();
      expect(abortMultipartUpload).not.toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['UPLOAD_CANCELED', UploadCanceledException],
    ['UPLOAD_EXPIRED', UploadExpiredException],
  ] as const)('distinguishes %s on resume only', async (category, error) => {
    findOne.mockResolvedValue({
      ...draft,
      status: VideoStatus.ERROR,
      failure_category: category,
      multipart_upload_id: null,
    });
    await expect(service.listParts('video', 'owner')).rejects.toThrow(error);
    await expect(service.cancel('video', 'owner')).rejects.toThrow(
      InvalidUploadStateException,
    );
    expect(listParts).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it('allows only cancellation after the multipart was already aborted', async () => {
    findOne.mockResolvedValue({ ...draft, multipart_upload_id: null });
    await expect(service.listParts('video', 'owner')).rejects.toThrow(
      InvalidUploadStateException,
    );
    await service.cancel('video', 'owner');
    expect(listParts).not.toHaveBeenCalled();
    expect(abortMultipartUpload).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledWith(
      { id: 'video', status: VideoStatus.DRAFT },
      {
        status: VideoStatus.ERROR,
        failure_category: 'UPLOAD_CANCELED',
        multipart_upload_id: null,
      },
    );
  });

  it('keeps the draft when storage cannot abort the upload', async () => {
    abortMultipartUpload.mockRejectedValue(new Error('storage offline'));
    await expect(service.cancel('video', 'owner')).rejects.toThrow(
      StorageUnavailableException,
    );
    expect(abortMultipartUpload).toHaveBeenCalledWith('key', 'upload');
    expect(update).not.toHaveBeenCalled();
  });

  it('distinguishes a missing multipart from a storage outage', async () => {
    listParts.mockRejectedValueOnce(
      Object.assign(new Error(), { name: 'NoSuchUpload' }),
    );
    await expect(service.listParts('video', 'owner')).rejects.toThrow(
      InvalidUploadStateException,
    );
    listParts.mockRejectedValueOnce(new Error('storage offline'));
    await expect(service.listParts('video', 'owner')).rejects.toThrow(
      StorageUnavailableException,
    );
  });
});
