import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule } from '@nestjs/config';
import videoUploadConfig from './video-upload.config';
import { ChannelsModule } from '../channels/channels.module';
import { StorageModule } from './storage.module';
import { VideoQueueModule } from './video-queue.module';
import { CompleteUploadController } from './complete-upload.controller';
import { CompleteUploadService } from './complete-upload.service';
import { GetVideoController } from './get-video.controller';
import { GetVideoService } from './get-video.service';
import { VideoDeliveryController } from './video-delivery.controller';
import { VideoDeliveryService } from './video-delivery.service';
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
    VideoQueueModule,
  ],
  controllers: [
    VideosController,
    UploadPartsController,
    UploadLifecycleController,
    CompleteUploadController,
    GetVideoController,
    VideoDeliveryController,
  ],
  providers: [
    VideosService,
    UploadPartsService,
    UploadLifecycleService,
    CompleteUploadService,
    GetVideoService,
    VideoDeliveryService,
  ],
  exports: [VideosService, UploadPartsService],
})
export class VideosModule {}
