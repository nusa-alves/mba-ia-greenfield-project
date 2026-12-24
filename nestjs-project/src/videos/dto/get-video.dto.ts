import { ApiProperty } from '@nestjs/swagger';
import { VideoStatus } from '../video.entity';

export class GetVideoResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  title: string;

  @ApiProperty({ format: 'uuid' })
  channel_id: string;

  @ApiProperty()
  original_filename: string;

  @ApiProperty()
  content_type: string;

  @ApiProperty({ type: 'integer', format: 'int64' })
  size_bytes: number;

  @ApiProperty({ enum: VideoStatus })
  status: VideoStatus;

  @ApiProperty({ type: 'integer', nullable: true })
  duration_seconds: number | null;

  @ApiProperty({ type: 'object', additionalProperties: true, nullable: true })
  source_metadata: Record<string, unknown> | null;

  @ApiProperty({ type: String, format: 'uri', nullable: true })
  thumbnail_url: string | null;

  @ApiProperty({ type: String, nullable: true })
  failure_category: string | null;

  @ApiProperty({ format: 'date-time' })
  created_at: string;

  @ApiProperty({ format: 'date-time' })
  updated_at: string;
}
