import { getQueueToken } from '@nestjs/bullmq';
import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Queue, QueueEvents } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { DataSource } from 'typeorm';
import { Channel } from '../channels/entities/channel.entity';
import databaseConfig from '../config/database.config';
import videoQueueConfig from '../config/video-queue.config';
import { User } from '../users/entities/user.entity';
import { VIDEO_PROCESSING_QUEUE } from './storage.constants';
import { StorageModule } from './storage.module';
import { StorageService } from './storage.service';
import { Video, VideoStatus } from './video.entity';
import { VideoQueueModule } from './video-queue.module';

describe('video.process (Compose worker)', () => {
  let app: TestingModule;
  let queue: Queue;
  let events: QueueEvents;
  let db: DataSource;

  beforeAll(async () => {
    const { host, port, username, password } = databaseConfig();
    app = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true }),
        StorageModule,
        VideoQueueModule,
        // The external Compose worker reads the development database.
        // Never synchronize schemas or run shared table cleanup here.
        TypeOrmModule.forRoot({
          type: 'postgres',
          host,
          port,
          username,
          password,
          database: 'streamtube',
          entities: [User, Channel, Video],
          synchronize: false,
        }),
      ],
    }).compile();
    await app.init();
    db = app.get(DataSource);
    queue = app.get(getQueueToken(VIDEO_PROCESSING_QUEUE));
    events = new QueueEvents(VIDEO_PROCESSING_QUEUE, {
      connection: { ...videoQueueConfig(), maxRetriesPerRequest: null },
    });
    await events.waitUntilReady();
  }, 30000);

  afterAll(async () => {
    await events?.close();
    await app?.close();
  });

  it.each([true, false])(
    'processes a completed upload (valid=%s)',
    async (valid) => {
      const body = valid
        ? readFileSync(join(__dirname, '../../test/fixtures/sample.mp4'))
        : Buffer.from('invalid video');
      const storage = app.get(StorageService);
      const videos = db.getRepository(Video);
      const id = randomUUID();
      const userId = randomUUID();
      const channelId = randomUUID();
      const objectKey = `videos/${id}/source`;
      const thumbnailPrefix = `videos/${id}/thumbnails/`;
      const key = thumbnailPrefix + '0.jpg';
      const read = () => videos.findOneByOrFail({ id });
      let inserted = false;
      try {
        await storage.putObject(objectKey, body, 'video/mp4');
        await db.transaction(async (manager) => {
          await manager.insert(User, {
            id: userId,
            email: `${userId}@example.com`,
            password: 'hashed',
          });
          await manager.insert(Channel, {
            id: channelId,
            name: 'Worker test',
            nickname: channelId,
            user_id: userId,
          });
          await manager.insert(Video, {
            id,
            channel_id: channelId,
            title: 'Worker test',
            original_filename: 'sample.mp4',
            content_type: 'video/mp4',
            size_bytes: String(body.length),
            object_key: objectKey,
            status: VideoStatus.PROCESSING,
            upload_completed_at: new Date(),
          });
        });
        inserted = true;
        expect((await read()).status).toBe(VideoStatus.PROCESSING);
        const job = await queue.add(
          'video.process',
          { videoId: id, objectKey, thumbnailPrefix },
          {
            jobId: id,
            attempts: 3,
            backoff: { type: 'exponential', delay: 1000 },
          },
        );
        const deadline = Date.now() + 30000;
        let result = await read();
        while (
          result.status === VideoStatus.PROCESSING &&
          Date.now() < deadline
        ) {
          await delay(100);
          result = await read();
        }
        if (!valid) {
          expect(result).toMatchObject({
            status: VideoStatus.ERROR,
            failure_category: 'INVALID_VIDEO',
            thumbnail_object_key: null,
            source_metadata: null,
          });
          await expect(job.waitUntilFinished(events, 5000)).rejects.toThrow(
            'INVALID_VIDEO',
          );
          expect((await queue.getJob(id))?.attemptsMade).toBe(1);
          return;
        }
        expect(result).toMatchObject({
          status: VideoStatus.READY,
          duration_seconds: 1,
          source_metadata: { width: 64, height: 64, codec: 'h264' },
          thumbnail_object_key: key,
          failure_category: null,
        });
        expect(result.processed_at).toBeInstanceOf(Date);
        await job.waitUntilFinished(events, 5000);
        const jpeg = await storage.getObject(key);
        expect((await jpeg.Body?.transformToByteArray())?.slice(0, 2)).toEqual(
          Uint8Array.of(255, 216),
        );
        const repeat = await queue.add(job.name, job.data, {
          jobId: id + '-repeat',
        });
        await repeat.waitUntilFinished(events, 5000);
        expect(await read()).toEqual(result);
        expect((await storage.headObject(key)).ETag).toBe(jpeg.ETag);
      } finally {
        await storage.deleteObject(objectKey);
        await storage.deleteObject(key);
        if (inserted) {
          await db.transaction(async (manager) => {
            await manager.delete(Video, { id, channel_id: channelId });
            await manager.delete(Channel, { id: channelId, user_id: userId });
            await manager.delete(User, {
              id: userId,
              email: `${userId}@example.com`,
            });
          });
          await queue.remove(id);
          await queue.remove(id + '-repeat');
        }
      }
    },
    60000,
  );
});
