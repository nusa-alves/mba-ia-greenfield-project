import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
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
import { RequestUploadPartsDto } from './dto/request-upload-parts.dto';
import { UploadPartUrlsResponseDto } from './dto/upload-part-url.dto';
import { UploadPartsService } from './upload-parts.service';

@ApiTags('videos')
@Controller('videos/:videoId/uploads')
export class UploadPartsController {
  constructor(private readonly uploadPartsService: UploadPartsService) {}

  @Post('parts')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Create presigned URLs for video upload parts',
    description:
      'Returns short-lived URLs so the client can upload parts directly to object storage.',
  })
  @ApiResponse({ status: 200, type: UploadPartUrlsResponseDto })
  @ApiResponse({
    status: 400,
    description: 'Invalid or out-of-range part numbers',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 401,
    description: 'Missing or invalid access token',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 403,
    description: 'Video is not owned by the caller',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 404,
    description: 'Video does not exist',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 409,
    description: 'Video does not have an active multipart upload',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 503,
    description: 'Storage could not sign the requested upload URLs',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  async createPartUrls(
    @Param('videoId', new ParseUUIDPipe()) videoId: string,
    @Body() request: RequestUploadPartsDto,
    @CurrentUser() user: JwtPayload,
  ): Promise<UploadPartUrlsResponseDto> {
    const parts = await this.uploadPartsService.createPartUrls(
      videoId,
      user.sub,
      request.part_numbers,
    );
    return { parts };
  }
}
