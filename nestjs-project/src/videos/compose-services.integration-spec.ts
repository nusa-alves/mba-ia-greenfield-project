import { lookup } from 'node:dns/promises';
import { readFile } from 'node:fs/promises';
import { createConnection } from 'node:net';
import { join } from 'node:path';

const minioEndpoint =
  process.env.MINIO_ENDPOINT_INTERNAL ?? 'http://minio:9000';
const workerEndpoint = 'http://video-worker:8080/health';
const redisHost = process.env.REDIS_HOST ?? 'redis';
const redisPort = Number(process.env.REDIS_PORT ?? 6379);

function redisInfo(): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: redisHost, port: redisPort });
    let response = '';
    socket.setTimeout(5000);
    socket.on('connect', () => socket.write('*1\r\n$4\r\nINFO\r\n'));
    socket.on('data', (chunk: Buffer) => {
      response += chunk.toString();
      if (response.includes('redis_version:')) socket.end();
    });
    socket.on('end', () => resolve(response));
    socket.on('timeout', () =>
      socket.destroy(new Error('Redis INFO timed out')),
    );
    socket.on('error', reject);
  });
}

describe('Compose video infrastructure', () => {
  it('uses the pinned MinIO release and waits for MinIO readiness', async () => {
    const compose = await readFile(join(process.cwd(), 'compose.yaml'), 'utf8');
    expect(compose).toContain('dappros/minio:RELEASE.2025-09-07T16-13-09Z');

    const deadline = Date.now() + 30_000;
    let status = 0;
    while (Date.now() < deadline) {
      try {
        status = (await fetch(`${minioEndpoint}/minio/health/ready`)).status;
        if (status === 200) break;
      } catch {
        // Wait for the real Compose service to become ready.
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }

    expect(status).toBe(200);
  }, 35_000);

  it('runs the pinned Redis release and resolves Compose service DNS', async () => {
    const stringMatcher = expect.any(String) as unknown as string;
    await expect(lookup('minio')).resolves.toMatchObject({
      address: stringMatcher,
    });
    await expect(lookup(redisHost)).resolves.toMatchObject({
      address: stringMatcher,
    });

    const info = await redisInfo();
    expect(info).toContain('redis_version:8.12.1');
  });

  it('provides FFmpeg and ffprobe in the worker and resolves its service dependencies', async () => {
    const response = await fetch(workerEndpoint);
    expect(response.status).toBe(200);
    const health = (await response.json()) as {
      ready: boolean;
      versions: { ffmpeg: string | null; ffprobe: string | null };
      addresses: { minio: string; redis: string };
    };

    expect(health.ready).toBe(true);
    expect(health.versions.ffmpeg).toMatch(/^ffmpeg version 5\.1\.9/);
    expect(health.versions.ffprobe).toMatch(/^ffprobe version 5\.1\.9/);
    expect(health.addresses.minio).toBeTruthy();
    expect(health.addresses.redis).toBeTruthy();
  }, 10_000);
});
