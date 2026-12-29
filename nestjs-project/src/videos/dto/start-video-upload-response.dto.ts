import { ApiProperty } from '@nestjs/swagger';
import { VideoStatus } from '../video.entity';
import type { VideoUploadResult } from '../videos.service';

export class StartVideoUploadResponseDto implements VideoUploadResult {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ enum: [VideoStatus.DRAFT] })
  status: VideoStatus.DRAFT;

  @ApiProperty()
  upload_id: string;

  @ApiProperty()
  object_key: string;

  @ApiProperty({ type: 'integer', minimum: 1 })
  part_size_bytes: number;
}
