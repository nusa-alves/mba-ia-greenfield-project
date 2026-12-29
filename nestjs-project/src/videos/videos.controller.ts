import { Body, Controller, Param, ParseUUIDPipe, Post } from '@nestjs/common';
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
import { StartVideoUploadResponseDto } from './dto/start-video-upload-response.dto';
import { StartVideoUploadDto } from './dto/start-video-upload.dto';
import { VideoUploadResult, VideosService } from './videos.service';

const schema = { $ref: getSchemaPath(ApiErrorEnvelope) };

@ApiTags('videos')
@Controller('channels/:channelId/videos/uploads')
export class VideosController {
  constructor(private readonly videosService: VideosService) {}

  @Post()
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Start a multipart upload for a channel video' })
  @ApiResponse({ status: 201, type: StartVideoUploadResponseDto })
  @ApiResponse({ status: 400, description: 'VALIDATION_ERROR', schema })
  @ApiResponse({ status: 401, description: 'UNAUTHORIZED', schema })
  @ApiResponse({ status: 403, description: 'CHANNEL_NOT_OWNED', schema })
  @ApiResponse({ status: 404, description: 'CHANNEL_NOT_FOUND', schema })
  @ApiResponse({ status: 413, description: 'VIDEO_TOO_LARGE', schema })
  @ApiResponse({ status: 503, description: 'STORAGE_UNAVAILABLE', schema })
  startUpload(
    @Param('channelId', new ParseUUIDPipe()) channelId: string,
    @Body() input: StartVideoUploadDto,
    @CurrentUser() user: JwtPayload,
  ): Promise<VideoUploadResult> {
    return this.videosService.startUpload(channelId, user.sub, input);
  }
}
