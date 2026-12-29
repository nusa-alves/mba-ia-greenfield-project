import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { GetVideoResponseDto } from './dto/get-video.dto';
import { StorageService } from './storage.service';
import { Video } from './video.entity';
import {
  StorageUnavailableException,
  VideoNotFoundException,
  VideoNotOwnedException,
} from './videos.exceptions';

const THUMBNAIL_URL_EXPIRES_SECONDS = 300;
const SAFE_FAILURE_CATEGORIES = new Set([
  'UPLOAD_CANCELED',
  'UPLOAD_EXPIRED',
  'INVALID_VIDEO',
  'PROCESSING_FAILED',
]);

@Injectable()
export class GetVideoService {
  constructor(
    @InjectRepository(Video)
    private readonly videos: Repository<Video>,
    private readonly storage: StorageService,
  ) {}

  async getVideo(
    videoId: string,
    userId: string,
  ): Promise<GetVideoResponseDto> {
    const video = await this.videos.findOne({
      where: { id: videoId },
      relations: { channel: true },
    });
    if (!video) throw new VideoNotFoundException();
    if (video.channel.user_id !== userId) throw new VideoNotOwnedException();

    return {
      id: video.id,
      title: video.title,
      channel_id: video.channel_id,
      original_filename: video.original_filename,
      content_type: video.content_type,
      size_bytes: Number(video.size_bytes),
      status: video.status,
      duration_seconds: video.duration_seconds,
      source_metadata: video.source_metadata,
      thumbnail_url: video.thumbnail_object_key
        ? await this.signThumbnail(video.thumbnail_object_key)
        : null,
      failure_category:
        video.failure_category &&
        SAFE_FAILURE_CATEGORIES.has(video.failure_category)
          ? video.failure_category
          : null,
      created_at: video.created_at.toISOString(),
      updated_at: video.updated_at.toISOString(),
    };
  }

  private async signThumbnail(key: string): Promise<string> {
    try {
      return await this.storage.presignGetObject(
        key,
        THUMBNAIL_URL_EXPIRES_SECONDS,
      );
    } catch {
      throw new StorageUnavailableException();
    }
  }
}
