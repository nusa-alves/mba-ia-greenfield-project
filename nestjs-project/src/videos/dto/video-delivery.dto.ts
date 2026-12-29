import { ApiProperty } from '@nestjs/swagger';

export class VideoDeliveryResponseDto {
  @ApiProperty({ format: 'uri' })
  url: string;

  @ApiProperty({ type: 'integer', description: 'URL lifetime in seconds' })
  expires_in: number;
}
