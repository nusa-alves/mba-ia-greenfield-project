import { ApiProperty } from '@nestjs/swagger';

export class UploadedPartDto {
  @ApiProperty({ type: 'integer', minimum: 1 })
  part_number: number;

  @ApiProperty()
  etag: string;

  @ApiProperty({ type: 'integer', minimum: 0 })
  size_bytes: number;
}

export class UploadedPartsResponseDto {
  @ApiProperty({ type: [UploadedPartDto] })
  parts: UploadedPartDto[];
}
