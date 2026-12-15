import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigType } from '@nestjs/config';
import { Repository } from 'typeorm';
import videoUploadConfig from './video-upload.config';
import { Video, VideoStatus } from './video.entity';
import { StorageService } from './storage.service';
import { ChannelsService } from '../channels/channels.service';
import {
  ChannelNotFoundException,
  ChannelNotOwnedException,
  InvalidVideoContentTypeException,
  StorageUnavailableException,
  VideoTooLargeException,
} from './videos.exceptions';

const MIN_PART_SIZE_BYTES = 5 * 1024 * 1024;
const MAX_PARTS = 10_000;

export interface VideoUploadInput {
  original_filename: string;
  content_type: string;
  size_bytes: number;
}

export interface VideoUploadResult {
  id: string;
  status: VideoStatus;
  upload_id: string;
  part_size_bytes: number;
  object_key: string;
}

@Injectable()
export class VideosService {
  constructor(
    @InjectRepository(Video)
    private readonly videos: Repository<Video>,
    private readonly channels: ChannelsService,
    private readonly storage: StorageService,
    @Inject(videoUploadConfig.KEY)
    private readonly config: ConfigType<typeof videoUploadConfig>,
  ) {}

  async startUpload(
    channelId: string,
    userId: string,
    input: VideoUploadInput,
  ): Promise<VideoUploadResult> {
    if (input.size_bytes > this.config.maxSizeBytes) {
      throw new VideoTooLargeException();
    }
    if (!input.content_type.toLowerCase().startsWith('video/')) {
      throw new InvalidVideoContentTypeException();
    }

    const channel = await this.channels.findById(channelId);
    if (!channel) throw new ChannelNotFoundException();
    if (channel.user_id !== userId) throw new ChannelNotOwnedException();

    const id = randomUUID();
    const objectKey = `videos/${id}/source`;
    const partSizeBytes = Math.max(
      MIN_PART_SIZE_BYTES,
      Math.ceil(input.size_bytes / MAX_PARTS),
    );

    let uploadId: string;
    try {
      uploadId = await this.storage.createMultipartUpload(
        objectKey,
        input.content_type,
      );
    } catch {
      throw new StorageUnavailableException();
    }

    try {
      await this.videos.save(
        this.videos.create({
          id,
          title: input.original_filename,
          channel_id: channel.id,
          original_filename: input.original_filename,
          content_type: input.content_type,
          size_bytes: String(input.size_bytes),
          object_key: objectKey,
          multipart_upload_id: uploadId,
          status: VideoStatus.DRAFT,
        }),
      );
    } catch (error) {
      try {
        await this.storage.abortMultipartUpload(objectKey, uploadId);
      } catch {
        // Preserve the persistence failure while making a best-effort cleanup.
      }
      throw error;
    }

    return {
      id,
      status: VideoStatus.DRAFT,
      upload_id: uploadId,
      part_size_bytes: partSizeBytes,
      object_key: objectKey,
    };
  }
}
