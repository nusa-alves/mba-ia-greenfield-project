import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import {
  ApiOperation,
  ApiResponse,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import { Public } from '../auth/decorators/public.decorator';
import { ApiErrorEnvelope } from '../common/openapi/api-error-envelope.dto';
import { VideoDeliveryResponseDto } from './dto/video-delivery.dto';
import { VideoDeliveryService } from './video-delivery.service';

@ApiTags('videos')
@ApiResponse({
  status: 400,
  description: 'VALIDATION_ERROR',
  schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
})
@ApiResponse({
  status: 404,
  description: 'VIDEO_NOT_FOUND',
  schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
})
@ApiResponse({
  status: 409,
  description: 'VIDEO_NOT_READY',
  schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
})
@ApiResponse({
  status: 503,
  description: 'STORAGE_UNAVAILABLE',
  schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
})
@Controller('videos')
export class VideoDeliveryController {
  constructor(private readonly service: VideoDeliveryService) {}

  @Public()
  @Get(':videoId/stream')
  @ApiResponse({ status: 200, type: VideoDeliveryResponseDto })
  @ApiOperation({
    summary: 'Get a streaming URL',
    description:
      'Returns a temporary storage URL supporting byte-range GET requests for a ready video.',
  })
  async stream(
    @Param('videoId', new ParseUUIDPipe()) videoId: string,
  ): Promise<VideoDeliveryResponseDto> {
    return this.service.createLink(videoId, 'stream');
  }

  @Public()
  @Get(':videoId/download')
  @ApiResponse({ status: 200, type: VideoDeliveryResponseDto })
  @ApiOperation({
    summary: 'Get a download URL',
    description:
      'Returns a temporary storage URL serving a ready video as an attachment.',
  })
  async download(
    @Param('videoId', new ParseUUIDPipe()) videoId: string,
  ): Promise<VideoDeliveryResponseDto> {
    return this.service.createLink(videoId, 'download');
  }
}
