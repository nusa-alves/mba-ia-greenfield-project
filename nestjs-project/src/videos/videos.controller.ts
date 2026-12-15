import { Body, Controller, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { JwtPayload } from '../auth/auth.types';
import { StartVideoUploadDto } from './dto/start-video-upload.dto';
import { VideoUploadResult, VideosService } from './videos.service';

@ApiTags('videos')
@Controller('channels/:channelId/videos/uploads')
export class VideosController {
  constructor(private readonly videosService: VideosService) {}

  @Post()
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Start a multipart upload for a channel video' })
  startUpload(
    @Param('channelId', new ParseUUIDPipe()) channelId: string,
    @Body() input: StartVideoUploadDto,
    @CurrentUser() user: JwtPayload,
  ): Promise<VideoUploadResult> {
    return this.videosService.startUpload(channelId, user.sub, input);
  }
}
