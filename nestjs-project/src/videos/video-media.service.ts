import { Injectable } from '@nestjs/common';
import { execFile } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { StorageService } from './storage.service';

const run = promisify(execFile);
const limits = {
  timeout: 120000,
  killSignal: 'SIGKILL',
  maxBuffer: 1024 * 1024,
} as const;
export class InvalidVideoError extends Error {}

export function normalizeProbe(data: unknown) {
  const probe = data as {
    format?: { duration?: unknown; format_name?: unknown };
    streams?: unknown[];
  };
  const duration = Number(probe?.format?.duration);
  const format = probe?.format?.format_name;
  const stream = Array.isArray(probe?.streams)
    ? (probe.streams[0] as {
        codec_name?: unknown;
        width?: unknown;
        height?: unknown;
      })
    : undefined;
  const width = stream?.width;
  const height = stream?.height;
  const codec = stream?.codec_name;
  if (
    !Number.isFinite(duration) ||
    duration <= 0 ||
    duration > 2147483647 ||
    typeof format !== 'string' ||
    !format ||
    typeof codec !== 'string' ||
    !codec ||
    typeof width !== 'number' ||
    !Number.isInteger(width) ||
    width <= 0 ||
    typeof height !== 'number' ||
    !Number.isInteger(height) ||
    height <= 0
  )
    throw new InvalidVideoError();
  return {
    duration_seconds: Math.ceil(duration),
    source_metadata: { format, codec, width, height },
  };
}

@Injectable()
export class VideoMediaService {
  constructor(private readonly storage: StorageService) {}

  async extract(key: string) {
    const dir = await mkdtemp(join(tmpdir(), 'video-'));
    try {
      const source = join(dir, 'source');
      const { Body } = await this.storage.getObject(key);
      if (!(Body instanceof Readable)) throw new Error('SOURCE_UNAVAILABLE');
      await pipeline(Body, createWriteStream(source));
      const metadata = await this.probe(source);
      const output = join(dir, 'frame.jpg');
      await run(
        'ffmpeg',
        [
          '-nostdin',
          '-v',
          'error',
          '-protocol_whitelist',
          'file',
          '-threads',
          '1',
          '-i',
          source,
          '-map',
          '0:V:0',
          '-frames:v',
          '1',
          '-vf',
          'scale=640:-2',
          '-threads',
          '1',
          output,
        ],
        limits,
      );
      const thumbnail = await readFile(output);
      if (!thumbnail.length) throw new InvalidVideoError();
      return { ...metadata, thumbnail };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  private async probe(
    source: string,
  ): Promise<ReturnType<typeof normalizeProbe>> {
    try {
      const { stdout } = await run(
        'ffprobe',
        [
          '-v',
          'error',
          '-protocol_whitelist',
          'file',
          '-select_streams',
          'V:0',
          '-show_entries',
          'format=duration,format_name:stream=codec_name,width,height',
          '-of',
          'json',
          source,
        ],
        limits,
      );
      return normalizeProbe(JSON.parse(stdout) as unknown);
    } catch (error: unknown) {
      if (
        error instanceof SyntaxError ||
        (typeof error === 'object' &&
          error !== null &&
          'code' in error &&
          error.code === 1)
      )
        throw new InvalidVideoError();
      throw error;
    }
  }
}
