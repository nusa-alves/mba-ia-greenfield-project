import { getQueueToken } from '@nestjs/bullmq';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { CompleteUploadService } from './complete-upload.service';
import { StorageService } from './storage.service';
import { VIDEO_PROCESSING_QUEUE } from './storage.constants';
import { VideoStatus } from './video.entity';

describe('CompleteUploadService', () => {
  let service: CompleteUploadService;
  const manager = { findOne: jest.fn(), save: jest.fn() };
  const storage = { completeMultipartUpload: jest.fn(), headObject: jest.fn() };
  const add = jest.fn();
  const draft = {
    id: 'video',
    channel: { user_id: 'owner' },
    status: VideoStatus.DRAFT,
    object_key: 'videos/video/source',
    size_bytes: '12',
    multipart_upload_id: 'upload',
  };
  const part = { part_number: 1, etag: '"tag"' };
  const complete = () => service.complete(draft.id, 'owner', [part]);
  beforeEach(async () => {
    jest.resetAllMocks();
    manager.findOne.mockResolvedValue({ ...draft });
    storage.headObject.mockResolvedValue({ ContentLength: 12 });
    const module = await Test.createTestingModule({
      providers: [
        CompleteUploadService,
        {
          provide: DataSource,
          useValue: {
            transaction: (fn: (m: typeof manager) => Promise<unknown>) =>
              fn(manager),
          },
        },
        { provide: StorageService, useValue: storage },
        { provide: getQueueToken(VIDEO_PROCESSING_QUEUE), useValue: { add } },
      ],
    }).compile();
    service = module.get(CompleteUploadService);
  });

  it('keeps quoted ETags and uses the video ID as job ID', async () => {
    await complete();
    expect(storage.completeMultipartUpload).toHaveBeenCalledWith(
      draft.object_key,
      'upload',
      [{ PartNumber: 1, ETag: part.etag }],
    );
    expect(add).toHaveBeenCalledWith(
      'video.process',
      expect.objectContaining({ videoId: draft.id }),
      expect.objectContaining({ jobId: draft.id }),
    );
  });
  it('rejects unordered or duplicate parts before storage', async () => {
    for (const part_number of [1, 2]) {
      await expect(
        service.complete(draft.id, 'owner', [{ ...part, part_number }, part]),
      ).rejects.toMatchObject({ errorCode: 'VALIDATION_ERROR' });
    }
    expect(storage.completeMultipartUpload).not.toHaveBeenCalled();
  });
  it.each([VideoStatus.PROCESSING, VideoStatus.READY, VideoStatus.ERROR])(
    'returns completed state %s without new work',
    async (status) => {
      manager.findOne.mockResolvedValue({
        ...draft,
        status,
        upload_completed_at: new Date(),
        multipart_upload_id: null,
      });
      await expect(complete()).resolves.toMatchObject({ status });
      expect(storage.completeMultipartUpload).not.toHaveBeenCalled();
      expect(add).not.toHaveBeenCalled();
    },
  );
  it('rejects an inactive draft', async () => {
    manager.findOne.mockResolvedValue({ ...draft, multipart_upload_id: null });
    await expect(complete()).rejects.toMatchObject({
      errorCode: 'INVALID_UPLOAD_STATE',
    });
  });
  it('rejects invalid ETags', async () => {
    storage.completeMultipartUpload.mockRejectedValue(
      Object.assign(new Error(), { name: 'InvalidPart' }),
    );
    await expect(complete()).rejects.toMatchObject({
      errorCode: 'INVALID_MULTIPART_PARTS',
    });
    expect(manager.save).not.toHaveBeenCalled();
  });
  it('does not publish an object with the wrong size', async () => {
    storage.headObject.mockResolvedValue({ ContentLength: 11 });
    await expect(complete()).rejects.toMatchObject({
      errorCode: 'STORAGE_UNAVAILABLE',
    });
    expect(manager.save).not.toHaveBeenCalled();
    expect(add).not.toHaveBeenCalled();
  });
  it('retains verified completion for reconciliation when enqueue fails', async () => {
    add.mockRejectedValue(new Error('offline'));
    await expect(complete()).rejects.toMatchObject({
      errorCode: 'QUEUE_UNAVAILABLE',
    });
    expect(manager.save).toHaveBeenCalledWith(
      expect.objectContaining({
        upload_completed_at: expect.any(Date) as unknown,
        status: VideoStatus.PROCESSING,
        multipart_upload_id: null,
      }),
    );
    expect(manager.save.mock.invocationCallOrder[0]).toBeLessThan(
      add.mock.invocationCallOrder[0],
    );
  });
});
