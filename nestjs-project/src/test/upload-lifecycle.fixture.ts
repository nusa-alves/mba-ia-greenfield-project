import { S3Client, UploadPartCommand } from '@aws-sdk/client-s3';
import type { INestApplicationContext } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Channel } from '../channels/entities/channel.entity';
import storageConfig from '../config/storage.config';
import { User } from '../users/entities/user.entity';
import { STORAGE_CLIENT } from '../videos/storage.constants';
import { StorageService } from '../videos/storage.service';
import { VideosService } from '../videos/videos.service';
import { cleanAllTables } from './create-test-data-source';

export async function createUploadFixture(app: INestApplicationContext) {
  const db = app.get(DataSource);
  await cleanAllTables(db);
  const owner = await db.getRepository(User).save({
    email: 'lifecycle@example.com',
    password: 'hashed',
  });
  const channel = await db.getRepository(Channel).save({
    name: 'Lifecycle',
    nickname: 'lifecycle',
    user_id: owner.id,
  });
  const draft = await app.get(VideosService).startUpload(channel.id, owner.id, {
    original_filename: 'resume.mp4',
    content_type: 'video/mp4',
    size_bytes: 6 * 1024 * 1024,
  });
  const client = app.get<S3Client>(STORAGE_CLIENT.INTERNAL);
  const storage = app.get(StorageService);

  async function putPart(partNumber: number, size: number) {
    const { ETag } = await client.send(
      new UploadPartCommand({
        Bucket: storageConfig().bucket,
        Key: draft.object_key,
        UploadId: draft.upload_id,
        PartNumber: partNumber,
        Body: Buffer.alloc(size, partNumber),
      }),
    );
    if (!ETag) throw new Error('Missing ETag on uploaded fixture part');
    return { part_number: partNumber, etag: ETag, size_bytes: size };
  }

  async function cleanup(): Promise<void> {
    try {
      await storage.abortMultipartUpload(draft.object_key, draft.upload_id);
    } catch (error) {
      if (!(error instanceof Error && error.name === 'NoSuchUpload'))
        throw error;
    }
  }

  return { draft, owner, putPart, cleanup };
}

export type UploadFixture = Awaited<ReturnType<typeof createUploadFixture>>;
