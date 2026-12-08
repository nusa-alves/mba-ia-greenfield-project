import { spawnSync } from 'node:child_process';
import { lookup } from 'node:dns/promises';
import { createServer } from 'node:http';

const binaries = ['ffmpeg', 'ffprobe'];
const requiredHosts = ['minio', 'redis'];

const server = createServer(async (request, response) => {
  if (request.url !== '/health') {
    response.writeHead(404).end();
    return;
  }

  const versions = Object.fromEntries(
    binaries.map((binary) => {
      const result = spawnSync(binary, ['-version'], { encoding: 'utf8' });
      return [binary, result.status === 0 ? result.stdout.split('\n')[0] : null];
    }),
  );

  try {
    const addresses = Object.fromEntries(
      await Promise.all(
        requiredHosts.map(async (hostname) => [hostname, (await lookup(hostname)).address]),
      ),
    );
    const ready = Object.values(versions).every(Boolean);
    response.writeHead(ready ? 200 : 503, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ ready, versions, addresses }));
  } catch (error) {
    response.writeHead(503, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ ready: false, versions, error: error.message }));
  }
});

server.listen(8080, '0.0.0.0');
