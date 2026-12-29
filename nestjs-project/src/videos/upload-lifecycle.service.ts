import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { UploadedPartDto } from './dto/uploaded-part.dto';
import { StorageService } from './storage.service';
import { Video, VideoStatus } from './video.entity';
import {
  InvalidUploadStateException,
  StorageUnavailableException,
  UploadCanceledException,
  UploadExpiredException,
  VideoNotFoundException,
  VideoNotOwnedException,
} from './videos.exceptions';

@Injectable()
export class UploadLifecycleService {
  constructor(
    @InjectRepository(Video)
    private readonly videos: Repository<Video>,
    private readonly storage: StorageService,
  ) {}

  private async ownedVideo(videoId: string, userId: string): Promise<Video> {
    const video = await this.videos.findOne({
      where: { id: videoId },
      relations: { channel: true },
    });
    if (!video) throw new VideoNotFoundException();
    if (video.channel.user_id !== userId) throw new VideoNotOwnedException();
    return video;
  }

  async listParts(videoId: string, userId: string): Promise<UploadedPartDto[]> {
    const video = await this.ownedVideo(videoId, userId);
    if (video.status === VideoStatus.ERROR) {
      if (video.failure_category === 'UPLOAD_CANCELED') {
        throw new UploadCanceledException();
      }
      if (video.failure_category === 'UPLOAD_EXPIRED') {
        throw new UploadExpiredException();
      }
    }
    if (video.status !== VideoStatus.DRAFT || !video.multipart_upload_id) {
      throw new InvalidUploadStateException();
    }

    try {
      const { Parts } = await this.storage.listParts(
        video.object_key,
        video.multipart_upload_id,
      );
      return Parts.map(({ PartNumber, ETag, Size }) => {
        if (PartNumber == null || !ETag || Size == null) {
          throw new StorageUnavailableException();
        }
        return { part_number: PartNumber, etag: ETag, size_bytes: Size };
      }).sort((a, b) => a.part_number - b.part_number);
    } catch (error) {
      if (error instanceof Error && error.name === 'NoSuchUpload') {
        throw new InvalidUploadStateException();
      }
      throw new StorageUnavailableException();
    }
  }

  async cancel(videoId: string, userId: string): Promise<void> {
    const video = await this.ownedVideo(videoId, userId);
    if (video.status !== VideoStatus.DRAFT) {
      throw new InvalidUploadStateException();
    }
    if (video.multipart_upload_id !== null) {
      try {
        await this.storage.abortMultipartUpload(
          video.object_key,
          video.multipart_upload_id,
        );
      } catch {
        throw new StorageUnavailableException();
      }
    }

    const result = await this.videos.update(
      { id: video.id, status: VideoStatus.DRAFT },
      {
        status: VideoStatus.ERROR,
        failure_category: 'UPLOAD_CANCELED',
        multipart_upload_id: null,
      },
    );
    if (!result.affected) throw new InvalidUploadStateException();
  }
}
