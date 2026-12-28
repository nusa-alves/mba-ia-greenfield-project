import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Channel } from '../channels/entities/channel.entity';
import databaseConfig from '../config/database.config';
import { User } from '../users/entities/user.entity';
import { StorageModule } from './storage.module';
import { Video } from './video.entity';
import { VideoMediaService } from './video-media.service';
import { VideoProcessorService } from './video-processor.service';
import { VideoQueueModule } from './video-queue.module';
import { VideoReconciliationService } from './video-reconciliation.service';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      useFactory: () => {
        const { name, ...connection } = databaseConfig();
        return {
          type: 'postgres',
          ...connection,
          database: name,
          entities: [User, Channel, Video],
          synchronize: false,
        };
      },
    }),
    TypeOrmModule.forFeature([Video]),
    StorageModule,
    VideoQueueModule,
  ],
  providers: [
    VideoMediaService,
    VideoProcessorService,
    VideoReconciliationService,
  ],
})
export class VideoWorkerModule {}
