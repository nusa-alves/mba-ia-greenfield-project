import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { UnrecoverableError } from 'bullmq';
import { StorageService } from './storage.service';
import { Video, VideoStatus } from './video.entity';
import {
  InvalidVideoError,
  normalizeProbe,
  VideoMediaService,
} from './video-media.service';
import { VideoProcessorService } from './video-processor.service';

describe('VideoProcessorService', () => {
  const probe = {
    format: {
      duration: '1.25',
      format_name: 'mov,mp4',
      tags: { private: 'discard' },
    },
    streams: [{ codec_name: 'h264', width: 320, height: 180 }],
  };
  const job = {
    name: 'video.process',
    data: {
      videoId: 'id',
      objectKey: 'videos/id/source',
      thumbnailPrefix: 'videos/id/thumbnails/',
    },
    opts: { attempts: 3 },
    attemptsMade: 0,
  };
  const videos = { existsBy: jest.fn(), update: jest.fn() };
  const storage = { putObject: jest.fn(), headObject: jest.fn() };
  const media = { extract: jest.fn() };
  let processor: VideoProcessorService;

  beforeEach(async () => {
    jest.resetAllMocks();
    videos.existsBy.mockResolvedValue(true);
    const module = await Test.createTestingModule({
      providers: [
        VideoProcessorService,
        { provide: getRepositoryToken(Video), useValue: videos },
        { provide: StorageService, useValue: storage },
        { provide: VideoMediaService, useValue: media },
      ],
    }).compile();
    processor = module.get(VideoProcessorService);
  });

  it('keeps only selected metadata and rounds duration up', () => {
    expect(normalizeProbe(probe)).toEqual({
      duration_seconds: 2,
      source_metadata: {
        format: 'mov,mp4',
        codec: 'h264',
        width: 320,
        height: 180,
      },
    });
  });
  it.each([
    { ...probe, streams: [] },
    { ...probe, format: { duration: 'N/A', format_name: 'mp4' } },
  ])('rejects unusable probe output', (input) => {
    expect(() => normalizeProbe(input)).toThrow(InvalidVideoError);
  });
  it('rejects invalid media without retry or diagnostic leakage', async () => {
    media.extract.mockRejectedValue(new InvalidVideoError('private path'));
    await expect(processor.process(job)).rejects.toThrow(UnrecoverableError);
    expect(videos.update).toHaveBeenCalledWith(
      expect.objectContaining({ status: VideoStatus.PROCESSING }),
      { status: VideoStatus.ERROR, failure_category: 'INVALID_VIDEO' },
    );
  });
  it('keeps processing when thumbnail verification fails before retry', async () => {
    media.extract.mockResolvedValue({
      ...normalizeProbe(probe),
      thumbnail: Buffer.from('jpeg'),
    });
    storage.headObject.mockResolvedValue({ ContentLength: 0 });
    await expect(processor.process(job)).rejects.toThrow('PROCESSING_FAILED');
    expect(videos.update).not.toHaveBeenCalled();
  });
  it('persists only a safe category after the last attempt', async () => {
    media.extract.mockRejectedValue(new Error('sensitive message'));
    await expect(
      processor.process({ ...job, attemptsMade: 2 }),
    ).rejects.toThrow(/^PROCESSING_FAILED$/);
    expect(videos.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'id' }),
      { status: VideoStatus.ERROR, failure_category: 'PROCESSING_FAILED' },
    );
  });
  it('does not write again for a terminal video', async () => {
    videos.existsBy.mockResolvedValue(false);
    await processor.process(job);
    expect(media.extract).not.toHaveBeenCalled();
    expect(storage.putObject).not.toHaveBeenCalled();
    expect(videos.update).not.toHaveBeenCalled();
  });
});
