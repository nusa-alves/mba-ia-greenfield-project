import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { DataSource } from 'typeorm';
import type {
  CompletePartDto,
  CompleteUploadResponseDto,
} from './dto/complete-upload.dto';
import { VIDEO_PROCESSING_QUEUE } from './storage.constants';
import { StorageService } from './storage.service';
import { Video, VideoStatus } from './video.entity';
import {
  InvalidMultipartPartsException,
  InvalidPartNumbersException,
  InvalidUploadStateException,
  QueueUnavailableException,
  StorageUnavailableException,
  VideoNotFoundException,
  VideoNotOwnedException,
} from './videos.exceptions';

const QUEUE_TIMEOUT_MS = 5000;

@Injectable()
export class CompleteUploadService {
  constructor(
    private readonly db: DataSource,
    private readonly storage: StorageService,
    @InjectQueue(VIDEO_PROCESSING_QUEUE) private readonly queue: Queue,
  ) {}

  async complete(
    videoId: string,
    userId: string,
    parts: CompletePartDto[],
  ): Promise<CompleteUploadResponseDto> {
    if (
      !parts.length ||
      parts.some(
        (part, i) => i > 0 && part.part_number <= parts[i - 1].part_number,
      )
    )
      throw new InvalidPartNumbersException();

    const { video, enqueue } = await this.db.transaction(async (manager) => {
      const video = await manager.findOne(Video, {
        where: { id: videoId },
        relations: { channel: true },
        lock: { mode: 'pessimistic_write', tables: ['videos'] },
      });
      if (!video) throw new VideoNotFoundException();
      if (video.channel.user_id !== userId) throw new VideoNotOwnedException();
      if (
        video.failure_category === 'UPLOAD_CANCELED' ||
        video.failure_category === 'UPLOAD_EXPIRED'
      )
        throw new InvalidUploadStateException();
      if (video.upload_completed_at && video.status !== VideoStatus.DRAFT)
        return { video, enqueue: false };
      if (video.status !== VideoStatus.DRAFT || !video.multipart_upload_id)
        throw new InvalidUploadStateException();

      await this.finishObject(video, video.multipart_upload_id, parts);
      video.status = VideoStatus.PROCESSING;
      video.multipart_upload_id = null;
      video.upload_completed_at = new Date();
      await manager.save(video);
      return { video, enqueue: true };
    });

    // Commit first so reconciliation can recover a failed enqueue.
    if (enqueue) await this.enqueue(video);
    return {
      id: video.id,
      status: video.status,
      message: 'Video upload completed; processing queued',
    };
  }

  private async finishObject(
    video: Video,
    uploadId: string,
    parts: CompletePartDto[],
  ): Promise<void> {
    try {
      await this.storage.completeMultipartUpload(
        video.object_key,
        uploadId,
        parts.map(({ part_number, etag }) => ({
          PartNumber: part_number,
          ETag: etag,
        })),
      );
    } catch (error) {
      if (
        error instanceof Error &&
        ['InvalidPart', 'InvalidPartOrder', 'EntityTooSmall'].includes(
          error.name,
        )
      )
        throw new InvalidMultipartPartsException();
      // A previous completion may have succeeded before verification or commit failed.
      if (!(error instanceof Error && error.name === 'NoSuchUpload'))
        throw new StorageUnavailableException();
    }
    try {
      const object = await this.storage.headObject(video.object_key);
      if (object.ContentLength !== Number(video.size_bytes))
        throw new StorageUnavailableException();
    } catch {
      throw new StorageUnavailableException();
    }
  }

  private async enqueue(video: Video): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        this.queue.add(
          'video.process',
          {
            videoId: video.id,
            objectKey: video.object_key,
            thumbnailPrefix: `videos/${video.id}/thumbnails/`,
          },
          {
            jobId: video.id,
            attempts: 3,
            backoff: { type: 'exponential', delay: 1000 },
          },
        ),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new QueueUnavailableException()),
            QUEUE_TIMEOUT_MS,
          );
        }),
      ]);
    } catch {
      throw new QueueUnavailableException();
    } finally {
      clearTimeout(timer);
    }
  }
}
