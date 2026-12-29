import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import type { JwtPayload } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ApiErrorEnvelope } from '../common/openapi/api-error-envelope.dto';
import { UploadedPartsResponseDto } from './dto/uploaded-part.dto';
import { UploadLifecycleService } from './upload-lifecycle.service';

const schema = { $ref: getSchemaPath(ApiErrorEnvelope) };

@ApiTags('videos')
@ApiBearerAuth('access-token')
@ApiResponse({ status: 400, description: 'Invalid video UUID', schema })
@ApiResponse({ status: 401, description: 'Missing or invalid token', schema })
@ApiResponse({ status: 403, description: 'VIDEO_NOT_OWNED', schema })
@ApiResponse({ status: 404, description: 'VIDEO_NOT_FOUND', schema })
@ApiResponse({ status: 503, description: 'STORAGE_UNAVAILABLE', schema })
@Controller('videos/:videoId/uploads')
export class UploadLifecycleController {
  constructor(private readonly lifecycle: UploadLifecycleService) {}

  @Get('parts')
  @ApiOperation({ summary: 'List received multipart parts in ascending order' })
  @ApiResponse({ status: 200, type: UploadedPartsResponseDto })
  @ApiResponse({
    status: 409,
    description: 'INVALID_UPLOAD_STATE, UPLOAD_CANCELED or UPLOAD_EXPIRED',
    schema,
  })
  async listParts(
    @Param('videoId', new ParseUUIDPipe()) videoId: string,
    @CurrentUser() user: JwtPayload,
  ): Promise<UploadedPartsResponseDto> {
    return { parts: await this.lifecycle.listParts(videoId, user.sub) };
  }

  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Cancel an incomplete video upload' })
  @ApiResponse({ status: 204, description: 'Upload canceled' })
  @ApiResponse({ status: 409, description: 'INVALID_UPLOAD_STATE', schema })
  async cancel(
    @Param('videoId', new ParseUUIDPipe()) videoId: string,
    @CurrentUser() user: JwtPayload,
  ): Promise<void> {
    await this.lifecycle.cancel(videoId, user.sub);
  }
}
