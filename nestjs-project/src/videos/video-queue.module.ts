import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigType } from '@nestjs/config';
import videoQueueConfig from '../config/video-queue.config';
import { VIDEO_PROCESSING_QUEUE } from './storage.constants';

@Module({
  imports: [
    ConfigModule.forFeature(videoQueueConfig),
    BullModule.forRootAsync({
      imports: [ConfigModule.forFeature(videoQueueConfig)],
      inject: [videoQueueConfig.KEY],
      useFactory: (config: ConfigType<typeof videoQueueConfig>) => ({
        connection: {
          host: config.host,
          port: config.port,
          maxRetriesPerRequest: null,
        },
      }),
    }),
    BullModule.registerQueue({ name: VIDEO_PROCESSING_QUEUE }),
  ],
  exports: [BullModule],
})
export class VideoQueueModule {}
