import { ConfigModule } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Channel } from '../channels/entities/channel.entity';
import { createTestDataSource } from '../test/create-test-data-source';
import { createUploadFixture } from '../test/upload-lifecycle.fixture';
import { User } from '../users/entities/user.entity';
import { StorageService } from './storage.service';
import { UploadLifecycleService } from './upload-lifecycle.service';
import { Video, VideoStatus } from './video.entity';
import { VideosModule } from './videos.module';

describe('UploadLifecycleService (integration)', () => {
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

  it('lists MinIO parts and persists cancellation after aborting the multipart', async () => {
    const service = module.get(UploadLifecycleService);
    const storage = module.get(StorageService);
    const fixture = await createUploadFixture(module);
    const { draft, owner } = fixture;
    try {
      const second = await fixture.putPart(2, 1024 * 1024);
      const first = await fixture.putPart(1, 5 * 1024 * 1024);
      expect(await service.listParts(draft.id, owner.id)).toEqual([
        first,
        second,
      ]);

      await service.cancel(draft.id, owner.id);

      await expect(
        storage.listParts(draft.object_key, draft.upload_id),
      ).rejects.toMatchObject({ name: 'NoSuchUpload' });
      const saved = await module
        .get(DataSource)
        .getRepository(Video)
        .findOneByOrFail({ id: draft.id });
      expect(saved).toMatchObject({
        status: VideoStatus.ERROR,
        failure_category: 'UPLOAD_CANCELED',
        multipart_upload_id: null,
      });
    } finally {
      await fixture.cleanup();
    }
  });
});
