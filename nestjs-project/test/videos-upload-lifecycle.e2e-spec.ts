import { S3Client } from '@aws-sdk/client-s3';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';
import request from 'supertest';
import type { App } from 'supertest/types';
import { DataSource, Repository } from 'typeorm';
import { AppModule } from '../src/app.module';
import { DomainExceptionFilter } from '../src/common/filters/domain-exception.filter';
import { UnauthorizedExceptionFilter } from '../src/common/filters/unauthorized-exception.filter';
import { ValidationExceptionFilter } from '../src/common/filters/validation-exception.filter';
import {
  createUploadFixture,
  type UploadFixture,
} from '../src/test/upload-lifecycle.fixture';
import { STORAGE_CLIENT } from '../src/videos/storage.constants';
import { StorageService } from '../src/videos/storage.service';
import { Video, VideoStatus } from '../src/videos/video.entity';

describe('videos-upload-lifecycle', () => {
  let app: INestApplication<App>;
  let videos: Repository<Video>;
  let fixture: UploadFixture;
  let path: string;
  let auth: string;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(
      new DomainExceptionFilter(),
      new ValidationExceptionFilter(),
      new UnauthorizedExceptionFilter(),
    );
    await app.init();
    videos = app.get(DataSource).getRepository(Video);
  }, 300000);

  beforeEach(async () => {
    app.get<ThrottlerStorageService>(ThrottlerStorage).storage.clear();
    fixture = await createUploadFixture(app);
    path = `/videos/${fixture.draft.id}/uploads`;
    const { id, email } = fixture.owner;
    auth = `Bearer ${await app.get(JwtService).signAsync({ sub: id, email })}`;
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await fixture.cleanup();
  });

  afterAll(async () => {
    await app.close();
  });

  function list() {
    return request(app.getHttpServer())
      .get(`${path}/parts`)
      .set('Authorization', auth);
  }

  async function cancel(): Promise<void> {
    await request(app.getHttpServer())
      .delete(path)
      .set('Authorization', auth)
      .expect(204, '');
    expect(
      await videos.findOneByOrFail({ id: fixture.draft.id }),
    ).toMatchObject({
      status: VideoStatus.ERROR,
      failure_category: 'UPLOAD_CANCELED',
      multipart_upload_id: null,
    });
  }

  it('list-empty-and-uploaded-parts-in-order', async () => {
    await list().expect(200, { parts: [] });
    const second = await fixture.putPart(2, 1024 * 1024);
    const first = await fixture.putPart(1, 5 * 1024 * 1024);
    await list().expect(200, { parts: [first, second] });
  });

  it('return-state-errors-when-upload-cannot-resume', async () => {
    await fixture.cleanup();
    const { id } = fixture.draft;
    await videos.update(id, { multipart_upload_id: null });
    const inactive = await list().expect(409);
    expect(inactive.body).toMatchObject({ error: 'INVALID_UPLOAD_STATE' });
    for (const category of ['UPLOAD_CANCELED', 'UPLOAD_EXPIRED']) {
      await videos.update(id, {
        status: VideoStatus.ERROR,
        failure_category: category,
      });
      const response = await list().expect(409);
      expect(response.body).toMatchObject({ error: category });
    }
  });

  it('abort-multipart-and-mark-upload-canceled', async () => {
    await fixture.putPart(1, 5 * 1024 * 1024);
    await cancel();
    const { object_key, upload_id } = fixture.draft;
    await expect(
      app.get(StorageService).listParts(object_key, upload_id),
    ).rejects.toMatchObject({ name: 'NoSuchUpload' });
  });

  it('cancel-draft-after-multipart-was-already-aborted', async () => {
    await fixture.cleanup();
    await videos.update(fixture.draft.id, { multipart_upload_id: null });
    const send = jest.spyOn(app.get<S3Client>(STORAGE_CLIENT.INTERNAL), 'send');
    await cancel();
    expect(send).not.toHaveBeenCalled();
  });
});
