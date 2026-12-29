import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { basename } from 'node:path/win32';
import { Repository } from 'typeorm';
import type { VideoDeliveryResponseDto } from './dto/video-delivery.dto';
import { StorageService } from './storage.service';
import { Video, VideoStatus } from './video.entity';
import {
  StorageUnavailableException,
  VideoNotFoundException,
  VideoNotReadyException,
} from './videos.exceptions';

const DELIVERY_URL_EXPIRES_SECONDS = 300;

function attachment(filename: string): string {
  const safeName = basename(filename)
    .replace(/[^a-zA-Z0-9._ -]+/g, '_')
    .replace(/^[. ]+|[. ]+$/g, '');
  return `attachment; filename="${safeName || 'video'}"`;
}

@Injectable()
export class VideoDeliveryService {
  constructor(
    @InjectRepository(Video)
    private readonly videos: Repository<Video>,
    private readonly storage: StorageService,
  ) {}

  async createLink(
    videoId: string,
    mode: 'stream' | 'download',
  ): Promise<VideoDeliveryResponseDto> {
    const video = await this.videos.findOne({
      where: { id: videoId },
      select: { status: true, object_key: true, original_filename: true },
    });
    if (!video) throw new VideoNotFoundException();
    if (video.status !== VideoStatus.READY) throw new VideoNotReadyException();

    const disposition =
      mode === 'download' ? attachment(video.original_filename) : undefined;
    try {
      const url = await this.storage.presignGetObject(
        video.object_key,
        DELIVERY_URL_EXPIRES_SECONDS,
        disposition,
      );
      return { url, expires_in: DELIVERY_URL_EXPIRES_SECONDS };
    } catch {
      throw new StorageUnavailableException();
    }
  }
}
