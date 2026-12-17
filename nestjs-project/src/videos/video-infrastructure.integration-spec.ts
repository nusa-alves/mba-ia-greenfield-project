import { randomUUID } from 'node:crypto';
import { Queue, QueueEvents, Worker } from 'bullmq';
import { Test, TestingModule } from '@nestjs/testing';
import { ConfigModule, ConfigType } from '@nestjs/config';
import { getQueueToken } from '@nestjs/bullmq';
import storageConfig from '../config/storage.config';
import videoQueueConfig from '../config/video-queue.config';
import { VIDEO_PROCESSING_QUEUE } from './storage.constants';
import { StorageModule } from './storage.module';
import { StorageService } from './storage.service';
import { VideoQueueModule } from './video-queue.module';

interface VideoProcessingJobData {
  videoId: string;
}

describe('Video storage and queue adapters (integration)', () => {
  let module: TestingModule;
  let storageService: StorageService;
  let queue: Queue;
  let storage: ConfigType<typeof storageConfig>;
  let redis: ConfigType<typeof videoQueueConfig>;

  beforeAll(async () => {
    module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true }),
        StorageModule,
        VideoQueueModule,
      ],
    }).compile();

    await module.init();
    storageService = module.get(StorageService);
    queue = module.get<Queue>(getQueueToken(VIDEO_PROCESSING_QUEUE));
    storage = module.get(storageConfig.KEY);
    redis = module.get(videoQueueConfig.KEY);
  }, 30000);

  afterAll(async () => {
    await module.close();
  });

  it('creates and aborts multipart uploads and reads/writes an object in MinIO', async () => {
    const key = `integration/${randomUUID()}.txt`;
    const body = 'storage integration probe';
    let uploadId: string | undefined;

    try {
      uploadId = await storageService.createMultipartUpload(key, 'text/plain');
      expect(uploadId).toBeTruthy();
      const listedParts = await storageService.listParts(key, uploadId);
      expect(listedParts.Parts ?? []).toEqual([]);

      const signedUrl = await storageService.presignUploadPart(
        key,
        uploadId,
        1,
        60,
      );
      expect(new URL(signedUrl).hostname).toBe(
        new URL(storage.publicEndpoint as string).hostname,
      );
      await storageService.abortMultipartUpload(key, uploadId);
      uploadId = undefined;

      await storageService.putObject(key, body, 'text/plain');
      await expect(storageService.headObject(key)).resolves.toMatchObject({
        ContentLength: Buffer.byteLength(body),
        ContentType: 'text/plain',
      });
      const result = await storageService.getObject(key);
      await expect(result.Body?.transformToString()).resolves.toBe(body);
    } finally {
      if (uploadId) await storageService.abortMultipartUpload(key, uploadId);
      await storageService.deleteObject(key);
    }
  }, 15000);

  it('publishes a job to Redis and consumes it with a BullMQ worker', async () => {
    const connection = {
      host: redis.host,
      port: redis.port,
      maxRetriesPerRequest: null,
    };
    const jobId = `integration-${randomUUID()}`;
    const queueEvents = new QueueEvents(VIDEO_PROCESSING_QUEUE, { connection });
    const worker = new Worker<
      VideoProcessingJobData,
      { videoId: string; processed: boolean }
    >(
      VIDEO_PROCESSING_QUEUE,
      (job) => Promise.resolve({ videoId: job.data.videoId, processed: true }),
      { connection },
    );

    try {
      await queueEvents.waitUntilReady();
      await worker.waitUntilReady();
      const job = await queue.add(
        'integration-probe',
        { videoId: jobId },
        { jobId },
      );

      await expect(job.waitUntilFinished(queueEvents, 10000)).resolves.toEqual({
        videoId: jobId,
        processed: true,
      });
    } finally {
      await worker.close();
      await queueEvents.close();
      await queue.remove(jobId);
    }
  }, 15000);
});
