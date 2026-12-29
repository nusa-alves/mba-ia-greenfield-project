import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type Job, UnrecoverableError } from 'bullmq';
import { Repository } from 'typeorm';
import { VIDEO_PROCESSING_QUEUE } from './storage.constants';
import { StorageService } from './storage.service';
import { Video, VideoStatus } from './video.entity';
import { InvalidVideoError, VideoMediaService } from './video-media.service';
import {
  RECONCILE_JOB,
  VideoReconciliationService,
} from './video-reconciliation.service';

interface VideoProcessData {
  videoId: string;
  objectKey: string;
  thumbnailPrefix: string;
}

@Processor(VIDEO_PROCESSING_QUEUE)
export class VideoProcessorService extends WorkerHost {
  constructor(
    @InjectRepository(Video) private readonly videos: Repository<Video>,
    private readonly storage: StorageService,
    private readonly media: VideoMediaService,
    @Optional() private readonly reconciliation?: VideoReconciliationService,
  ) {
    super();
  }

  async process(
    job: Pick<Job<VideoProcessData>, 'name' | 'data' | 'opts' | 'attemptsMade'>,
  ): Promise<void> {
    if (job.name === RECONCILE_JOB && this.reconciliation) {
      return this.reconciliation.run();
    }
    const { videoId, objectKey, thumbnailPrefix } = job.data;
    if (
      job.name !== 'video.process' ||
      !videoId ||
      objectKey !== `videos/${videoId}/source` ||
      thumbnailPrefix !== `videos/${videoId}/thumbnails/`
    )
      throw new UnrecoverableError('INVALID_JOB');
    const target = {
      id: videoId,
      object_key: objectKey,
      status: VideoStatus.PROCESSING,
    };
    try {
      if (!(await this.videos.existsBy(target))) return;
      const { thumbnail, ...metadata } = await this.media.extract(objectKey);
      const frameId = '0';
      const key = `${thumbnailPrefix}${frameId}.jpg`;
      await this.storage.putObject(key, thumbnail, 'image/jpeg');
      const stored = await this.storage.headObject(key);
      if (stored.ContentLength !== thumbnail.length)
        throw new Error('THUMBNAIL_UNAVAILABLE');
      await this.videos.update(target, {
        ...metadata,
        thumbnail_object_key: key,
        processed_at: new Date(),
        failure_category: null,
        status: VideoStatus.READY,
      });
    } catch (error) {
      const invalid = error instanceof InvalidVideoError;
      if (!invalid && job.attemptsMade + 1 < (job.opts.attempts ?? 1))
        throw new Error('PROCESSING_FAILED');
      const category = invalid ? 'INVALID_VIDEO' : 'PROCESSING_FAILED';
      try {
        await this.videos.update(target, {
          status: VideoStatus.ERROR,
          failure_category: category,
        });
      } catch {
        throw new Error('PROCESSING_FAILED');
      }
      throw new UnrecoverableError(category);
    }
  }
}
