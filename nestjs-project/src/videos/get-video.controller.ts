import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { JwtPayload } from '../auth/auth.types';
import { ApiErrorEnvelope } from '../common/openapi/api-error-envelope.dto';
import { GetVideoResponseDto } from './dto/get-video.dto';
import { GetVideoService } from './get-video.service';

@ApiTags('videos')
@Controller('videos')
export class GetVideoController {
  constructor(private readonly service: GetVideoService) {}

  @Get(':videoId')
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Get an owned video',
    description:
      'Returns upload and processing status, metadata and a temporary thumbnail URL when available.',
  })
  @ApiResponse({ status: 200, type: GetVideoResponseDto })
  @ApiResponse({
    status: 400,
    description: 'VALIDATION_ERROR',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 401,
    description: 'UNAUTHORIZED',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 403,
    description: 'VIDEO_NOT_OWNED',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 404,
    description: 'VIDEO_NOT_FOUND',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 503,
    description: 'STORAGE_UNAVAILABLE',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  async getVideo(
    @Param('videoId', new ParseUUIDPipe()) videoId: string,
    @CurrentUser() user: JwtPayload,
  ): Promise<GetVideoResponseDto> {
    return this.service.getVideo(videoId, user.sub);
  }
}
