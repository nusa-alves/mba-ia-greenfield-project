import { request as httpRequest } from 'node:http';
import storageConfig from '../config/storage.config';
import { ConfigModule } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Channel } from '../channels/entities/channel.entity';
import { createTestDataSource } from '../test/create-test-data-source';
import { createUploadFixture } from '../test/upload-lifecycle.fixture';
import { User } from '../users/entities/user.entity';
import { StorageService } from './storage.service';
import { VideoDeliveryService } from './video-delivery.service';
import { Video, VideoStatus } from './video.entity';
import { VideosModule } from './videos.module';

describe('VideoDeliveryService (integration)', () => {
  let module: TestingModule;

  beforeAll(async () => {
    module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true }),
        TypeOrmModule.forRoot(
          createTestDataSource([User, Channel, Video]).options,
        ),
        VideosModule,
      ],
    }).compile();
    await module.init();
  });

  afterAll(async () => {
    await module.close();
  });

  it('serves byte ranges and the same source as a sanitized attachment', async () => {
    const fixture = await createUploadFixture(module);
    const { draft } = fixture;
    const service = module.get(VideoDeliveryService);
    const storage = module.get(StorageService);
    const source = Buffer.from('0123456789');
    try {
      await storage.putObject(draft.object_key, source, 'video/mp4');
      const videos = module.get(DataSource).getRepository(Video);
      await videos.update(draft.id, {
        status: VideoStatus.READY,
        original_filename: '../private\\clip"\r\nname.mp4',
      });
      const stream = await service.createLink(draft.id, 'stream');
      const download = await service.createLink(draft.id, 'download');
      const endpoint = storageConfig();
      for (const link of [stream, download]) {
        const url = new URL(link.url);
        expect(url.origin).toBe(new URL(endpoint.publicEndpoint!).origin);
        expect(url.searchParams.get('X-Amz-Expires')).toBe(
          String(link.expires_in),
        );
        expect(link.expires_in).toBe(300);
      }
      const playback = new URL(stream.url);
      expect(playback.searchParams.has('response-content-disposition')).toBe(
        false,
      );
      const partial = await fetchObject(playback, 'bytes=2-5');
      expect(partial.status).toBe(206);
      expect(partial.headers['content-range']).toBe('bytes 2-5/10');
      expect(partial.body).toEqual(source.subarray(2, 6));
      const attachment = new URL(download.url);
      const disposition = 'attachment; filename="clip_name.mp4"';
      expect(attachment.searchParams.get('response-content-disposition')).toBe(
        disposition,
      );
      const full = await fetchObject(attachment);
      expect(full.status).toBe(200);
      expect(full.headers['content-disposition']).toBe(disposition);
      expect(full.body).toEqual(source);
    } finally {
      await storage.deleteObject(draft.object_key);
      await fixture.cleanup();
    }
  });
});

// Reach MinIO inside Compose while preserving the signed public Host.
async function fetchObject(url: URL, range?: string) {
  const target = new URL(
    url.pathname + url.search,
    storageConfig().internalEndpoint,
  );
  return new Promise<{
    status: number | undefined;
    headers: import('node:http').IncomingHttpHeaders;
    body: Buffer;
  }>((resolve, reject) => {
    const req = httpRequest(
      target,
      { headers: { Host: url.host, ...(range ? { Range: range } : {}) } },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('error', reject);
        res.on('end', () =>
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks),
          }),
        );
      },
    );
    req.on('error', reject);
    req.end();
  });
}
