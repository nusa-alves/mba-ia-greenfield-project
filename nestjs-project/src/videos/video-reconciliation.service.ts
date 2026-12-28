import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import { IsNull, LessThan, MoreThan, Not, Repository } from 'typeorm';
import { VIDEO_PROCESSING_QUEUE } from './storage.constants';
import { StorageService } from './storage.service';
import { Video, VideoStatus } from './video.entity';

export const RECONCILE_JOB = 'video.reconcile';

@Injectable()
export class VideoReconciliationService implements OnApplicationBootstrap {
  constructor(
    @InjectQueue(VIDEO_PROCESSING_QUEUE) private readonly queue: Queue,
    @InjectRepository(Video) private readonly videos: Repository<Video>,
    private readonly storage: StorageService,
    private readonly config: ConfigService,
  ) {}

  private duration(key: string, fallback: number): number {
    const value = Number(this.config.get<string>(key));
    return Number.isSafeInteger(value) && value > 0 ? value : fallback;
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.queue.upsertJobScheduler(
      RECONCILE_JOB,
      { every: this.duration('VIDEO_RECONCILE_INTERVAL_MS', 900000) },
      {
        name: RECONCILE_JOB,
        data: {
          kind: 'reconcile-uploads',
          triggeredAt: new Date().toISOString(),
        },
        opts: { removeOnComplete: 20, removeOnFail: 20 },
      },
    );
  }

  async run(): Promise<void> {
    const now = Date.now();
    const abort = new Date(
      now - this.duration('VIDEO_MULTIPART_TTL_MS', 86400000),
    );
    const expire = new Date(
      now - this.duration('VIDEO_DRAFT_TTL_MS', 604800000),
    );
    const draft = { status: VideoStatus.DRAFT, upload_completed_at: IsNull() };
    let cursor: string | undefined;
    let failed = false;
    try {
      for (;;) {
        const page: Video[] = await this.videos.find({
          select: { id: true, status: true, object_key: true },
          where: [
            {
              ...draft,
              created_at: LessThan(abort),
              multipart_upload_id: Not(IsNull()),
            },
            { ...draft, created_at: LessThan(expire) },
            {
              status: VideoStatus.PROCESSING,
              upload_completed_at: Not(IsNull()),
            },
          ].map((filter) =>
            cursor ? { ...filter, id: MoreThan(cursor) } : filter,
          ),
          order: { id: 'ASC' },
          take: 50,
        });
        if (!page.length) break;
        for (const video of page) {
          cursor = video.id;
          const [result] = await Promise.allSettled([
            video.status === VideoStatus.PROCESSING
              ? this.recover(video)
              : this.clean(video.id, abort, expire),
          ]);
          if (result.status === 'rejected') failed = true;
        }
      }
    } catch {
      throw new Error('RECONCILIATION_FAILED');
    }
    if (failed) throw new Error('RECONCILIATION_INCOMPLETE');
  }

  private async recover(video: Video): Promise<void> {
    if (await this.queue.getJob(video.id)) return;
    await this.queue.add(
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
    );
  }

  private async clean(id: string, abort: Date, expire: Date): Promise<void> {
    await this.videos.manager.transaction(async (manager) => {
      const video = await manager.findOne(Video, {
        where: { id, status: VideoStatus.DRAFT, upload_completed_at: IsNull() },
        lock: { mode: 'pessimistic_write' },
      });
      if (!video) return;
      const expired = video.created_at < expire;
      if (video.multipart_upload_id && (expired || video.created_at < abort)) {
        try {
          await this.storage.abortMultipartUpload(
            video.object_key,
            video.multipart_upload_id,
          );
        } catch (error) {
          if (!(error instanceof Error && error.name === 'NoSuchUpload'))
            throw error;
        }
        video.multipart_upload_id = null;
      }
      if (expired) {
        await this.storage.deleteObject(video.object_key);
        video.status = VideoStatus.ERROR;
        video.failure_category = 'UPLOAD_EXPIRED';
      }
      await manager.save(video);
    });
  }
}
