import { ApiProperty } from '@nestjs/swagger';

export class UploadPartUrlDto {
  @ApiProperty({ example: 1 })
  part_number: number;

  @ApiProperty({ example: 'https://storage.example.com/bucket/object?...' })
  url: string;

  @ApiProperty({ example: 900 })
  expires_in: number;
}

export class UploadPartUrlsResponseDto {
  @ApiProperty({ type: [UploadPartUrlDto] })
  parts: UploadPartUrlDto[];
}
