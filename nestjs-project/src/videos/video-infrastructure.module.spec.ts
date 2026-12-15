import { S3Client } from '@aws-sdk/client-s3';
import { Test } from '@nestjs/testing';
import { ConfigModule, ConfigType } from '@nestjs/config';
import { getQueueToken } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import storageConfig from '../config/storage.config';
import videoQueueConfig from '../config/video-queue.config';
import { STORAGE_CLIENT, VIDEO_PROCESSING_QUEUE } from './storage.constants';
import { StorageModule } from './storage.module';
import { StorageService } from './storage.service';
import { VideoQueueModule } from './video-queue.module';

describe('Video infrastructure modules', () => {
  it('compiles S3 clients, storage adapter, and the configured BullMQ queue', async () => {
    const module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true }),
        StorageModule,
        VideoQueueModule,
      ],
    }).compile();

    expect(module.get(StorageService)).toBeInstanceOf(StorageService);
    expect(module.get<S3Client>(STORAGE_CLIENT.INTERNAL)).toBeInstanceOf(
      S3Client,
    );
    expect(module.get<S3Client>(STORAGE_CLIENT.PUBLIC)).toBeInstanceOf(
      S3Client,
    );
    expect(
      module.get<Queue>(getQueueToken(VIDEO_PROCESSING_QUEUE)),
    ).toBeDefined();
    expect(
      module.get<ConfigType<typeof storageConfig>>(storageConfig.KEY).bucket,
    ).toBeTruthy();
    expect(
      module.get<ConfigType<typeof videoQueueConfig>>(videoQueueConfig.KEY)
        .host,
    ).toBe('redis');

    await module.close();
  }, 30000);
});
