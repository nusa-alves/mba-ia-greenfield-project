import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule } from '@nestjs/config';
import videoUploadConfig from './video-upload.config';
import { ChannelsModule } from '../channels/channels.module';
import { StorageModule } from './storage.module';
import { VideosController } from './videos.controller';
import { VideosService } from './videos.service';
import { Video } from './video.entity';
import { UploadPartsController } from './upload-parts.controller';
import { UploadPartsService } from './upload-parts.service';
import { UploadLifecycleController } from './upload-lifecycle.controller';
import { UploadLifecycleService } from './upload-lifecycle.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Video]),
    ConfigModule.forFeature(videoUploadConfig),
    ChannelsModule,
    StorageModule,
  ],
  controllers: [
    VideosController,
    UploadPartsController,
    UploadLifecycleController,
  ],
  providers: [VideosService, UploadPartsService, UploadLifecycleService],
  exports: [VideosService, UploadPartsService],
})
export class VideosModule {}
