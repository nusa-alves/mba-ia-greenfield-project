import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { StorageService } from './storage.service';
import { Video, VideoStatus } from './video.entity';
import { calculateUploadPartCount } from './video-upload.util';
import {
  MAX_UPLOAD_PARTS,
  VIDEO_PART_URL_EXPIRES_SECONDS,
} from './video-upload.constants';
import {
  InvalidPartNumbersException,
  InvalidUploadStateException,
  StorageUnavailableException,
  VideoNotFoundException,
  VideoNotOwnedException,
} from './videos.exceptions';

export interface UploadPartUrl {
  part_number: number;
  url: string;
  expires_in: number;
}

@Injectable()
export class UploadPartsService {
  constructor(
    @InjectRepository(Video)
    private readonly videos: Repository<Video>,
    private readonly storage: StorageService,
  ) {}

  async createPartUrls(
    videoId: string,
    userId: string,
    partNumbers: number[],
  ): Promise<UploadPartUrl[]> {
    if (
      !partNumbers.length ||
      partNumbers.length > MAX_UPLOAD_PARTS ||
      partNumbers.some(
        (partNumber) => !Number.isInteger(partNumber) || partNumber < 1,
      ) ||
      new Set(partNumbers).size !== partNumbers.length
    ) {
      throw new InvalidPartNumbersException();
    }

    const video = await this.videos.findOne({
      where: { id: videoId },
      relations: { channel: true },
    });
    if (!video) throw new VideoNotFoundException();
    if (video.channel.user_id !== userId) throw new VideoNotOwnedException();
    if (video.status !== VideoStatus.DRAFT || !video.multipart_upload_id) {
      throw new InvalidUploadStateException();
    }

    const partCount = calculateUploadPartCount(Number(video.size_bytes));
    if (partNumbers.some((partNumber) => partNumber > partCount)) {
      throw new InvalidPartNumbersException();
    }

    try {
      return await Promise.all(
        partNumbers.map(async (partNumber) => ({
          part_number: partNumber,
          url: await this.storage.presignUploadPart(
            video.object_key,
            video.multipart_upload_id as string,
            partNumber,
            VIDEO_PART_URL_EXPIRES_SECONDS,
          ),
          expires_in: VIDEO_PART_URL_EXPIRES_SECONDS,
        })),
      );
    } catch {
      throw new StorageUnavailableException();
    }
  }
}
