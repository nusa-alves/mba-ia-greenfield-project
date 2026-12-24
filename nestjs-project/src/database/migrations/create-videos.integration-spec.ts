import { DataSource, QueryRunner } from 'typeorm';
import { CreateVideos1797338613500 } from './1797338613500-CreateVideos';
import { createTestDataSource } from '../../test/create-test-data-source';

describe('CreateVideos migration (integration)', () => {
  let dataSource: DataSource;
  let queryRunner: QueryRunner;
  let migration: CreateVideos1797338613500;

  beforeAll(async () => {
    dataSource = createTestDataSource([], { synchronize: false });
    await dataSource.initialize();
  });

  beforeEach(async () => {
    migration = new CreateVideos1797338613500();
    queryRunner = dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();
    await queryRunner.query('CREATE EXTENSION IF NOT EXISTS "uuid-ossp"');
    const channels = (await queryRunner.query(
      `SELECT to_regclass('public.channels') AS table_name`,
    )) as { table_name: string | null }[];
    if (channels[0].table_name === null) {
      await queryRunner.query(
        'CREATE TABLE "channels" ("id" uuid PRIMARY KEY DEFAULT uuid_generate_v4())',
      );
    }
    await queryRunner.query('DROP TABLE IF EXISTS "videos" CASCADE');
    await queryRunner.query(
      'DROP TYPE IF EXISTS "public"."videos_status_enum"',
    );
  });

  afterEach(async () => {
    try {
      if (queryRunner.isTransactionActive) {
        await queryRunner.rollbackTransaction();
      }
    } finally {
      await queryRunner.release();
    }
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  it('creates videos with its required columns, FK, and lookup indexes', async () => {
    await migration.up(queryRunner);

    const columns = (await queryRunner.query(
      `SELECT column_name, is_nullable
       FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'videos'`,
    )) as { column_name: string; is_nullable: string }[];
    expect(
      columns.find((column) => column.column_name === 'title')?.is_nullable,
    ).toBe('NO');
    expect(
      columns.find((column) => column.column_name === 'channel_id')
        ?.is_nullable,
    ).toBe('NO');

    const foreignKeys = (await queryRunner.query(
      `SELECT constraint_name FROM information_schema.table_constraints
       WHERE table_schema = 'public' AND table_name = 'videos'
         AND constraint_type = 'FOREIGN KEY'`,
    )) as { constraint_name: string }[];
    expect(foreignKeys).toHaveLength(1);

    const indexes = (await queryRunner.query(
      `SELECT indexname FROM pg_indexes
       WHERE schemaname = 'public' AND tablename = 'videos'`,
    )) as { indexname: string }[];
    expect(indexes.map((index) => index.indexname)).toEqual(
      expect.arrayContaining([
        'IDX_videos_channel_created_at',
        'IDX_videos_status_updated_at',
      ]),
    );
  });

  it('reverts videos and its status enum cleanly', async () => {
    await migration.up(queryRunner);
    await migration.down(queryRunner);

    const table = (await queryRunner.query(
      `SELECT to_regclass('public.videos') AS table_name`,
    )) as { table_name: string | null }[];
    expect(table[0].table_name).toBeNull();

    const enumType = (await queryRunner.query(
      `SELECT 1 FROM pg_type WHERE typname = 'videos_status_enum'`,
    )) as unknown[];
    expect(enumType).toHaveLength(0);
  });
});
