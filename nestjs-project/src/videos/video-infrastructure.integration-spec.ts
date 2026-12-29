import { randomUUID } from 'node:crypto';
import { Queue } from 'bullmq';
import { Test, TestingModule } from '@nestjs/testing';
import { ConfigModule, ConfigType } from '@nestjs/config';
import storageConfig from '../config/storage.config';
import videoQueueConfig from '../config/video-queue.config';
import { StorageModule } from './storage.module';
import { StorageService } from './storage.service';
import { VideoQueueModule } from './video-queue.module';

describe('Video storage and queue adapters (integration)', () => {
  let module: TestingModule;
  let storageService: StorageService;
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

  it('publishes a job to an isolated Redis queue', async () => {
    const queue = new Queue('integration-' + randomUUID(), {
      connection: { ...redis, maxRetriesPerRequest: null },
    });
    const videoId = randomUUID();
    try {
      await queue.add('integration-probe', { videoId }, { jobId: videoId });
      expect(await queue.getWaiting()).toMatchObject([
        { id: videoId, name: 'integration-probe', data: { videoId } },
      ]);
    } finally {
      await queue.obliterate();
      await queue.close();
    }
  }, 15000);
});
