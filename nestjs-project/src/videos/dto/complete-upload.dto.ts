import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsInt,
  IsObject,
  IsString,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { VideoStatus } from '../video.entity';
import { MAX_UPLOAD_PARTS } from '../video-upload.constants';

export class CompletePartDto {
  @ApiProperty({ type: 'integer', minimum: 1, maximum: MAX_UPLOAD_PARTS })
  @IsInt()
  @Min(1)
  @Max(MAX_UPLOAD_PARTS)
  part_number: number;

  @ApiProperty({ example: '"e2fc714c4727ee9395f324cd2e7f331f"' })
  @IsString()
  @Matches(/\S/)
  etag: string;
}

export class CompleteUploadDto {
  @ApiProperty({
    type: [CompletePartDto],
    minItems: 1,
    maxItems: MAX_UPLOAD_PARTS,
    description: 'Parts in strictly increasing part_number order',
  })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(MAX_UPLOAD_PARTS)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => CompletePartDto)
  parts: CompletePartDto[];
}

export class CompleteUploadResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({
    enum: [VideoStatus.PROCESSING, VideoStatus.READY, VideoStatus.ERROR],
  })
  status: VideoStatus;

  @ApiProperty({ example: 'Video upload completed; processing queued' })
  message: string;
}
