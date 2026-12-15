import { S3Client } from '@aws-sdk/client-s3';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigType } from '@nestjs/config';
import storageConfig from '../config/storage.config';
import { STORAGE_CLIENT } from './storage.constants';
import { StorageService } from './storage.service';

function createCredentials(
  config: ConfigType<typeof storageConfig>,
): { accessKeyId: string; secretAccessKey: string } | undefined {
  const { accessKeyId, secretAccessKey } = config;
  if (!accessKeyId && !secretAccessKey) return undefined;
  if (!accessKeyId || !secretAccessKey) {
    throw new Error(
      'Both storage access key and secret key must be configured',
    );
  }

  return { accessKeyId, secretAccessKey };
}

@Module({
  imports: [ConfigModule.forFeature(storageConfig)],
  providers: [
    {
      provide: STORAGE_CLIENT.INTERNAL,
      inject: [storageConfig.KEY],
      useFactory: (config: ConfigType<typeof storageConfig>): S3Client =>
        new S3Client({
          region: config.region,
          endpoint: config.internalEndpoint,
          forcePathStyle: config.forcePathStyle,
          credentials: createCredentials(config),
        }),
    },
    {
      provide: STORAGE_CLIENT.PUBLIC,
      inject: [storageConfig.KEY],
      useFactory: (config: ConfigType<typeof storageConfig>): S3Client =>
        new S3Client({
          region: config.region,
          endpoint: config.publicEndpoint,
          forcePathStyle: config.forcePathStyle,
          credentials: createCredentials(config),
        }),
    },
    StorageService,
  ],
  exports: [STORAGE_CLIENT.INTERNAL, STORAGE_CLIENT.PUBLIC, StorageService],
})
export class StorageModule {}
