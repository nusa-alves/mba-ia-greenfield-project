import { NestFactory } from '@nestjs/core';
import { execFileSync } from 'node:child_process';
import { lookup } from 'node:dns/promises';
import { createServer } from 'node:http';
import { VideoProcessorService } from './videos/video-processor.service';
import { VideoWorkerModule } from './videos/video-worker.module';

async function bootstrap(): Promise<void> {
  const versions = Object.fromEntries(
    ['ffmpeg', 'ffprobe'].map((binary) => [
      binary,
      execFileSync(binary, ['-version'], {
        encoding: 'utf8',
        timeout: 5000,
      }).split('\n')[0],
    ]),
  );
  const app = await NestFactory.createApplicationContext(VideoWorkerModule);
  const { worker } = app.get(VideoProcessorService);
  await worker.waitUntilReady();
  const [minio, redis] = await Promise.all([lookup('minio'), lookup('redis')]);
  const server = createServer((req, res) => {
    if (req.url !== '/health') {
      res.writeHead(404).end();
      return;
    }
    const ready = worker.isRunning() && !worker.isPaused();
    res.writeHead(ready ? 200 : 503, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        ready,
        versions,
        addresses: { minio: minio.address, redis: redis.address },
      }),
    );
  });
  server.listen(8080, '0.0.0.0');
  const shutdown = async () => {
    server.close();
    await app.close();
  };
  process.once('SIGTERM', () => void shutdown());
  process.once('SIGINT', () => void shutdown());
}

void bootstrap();
