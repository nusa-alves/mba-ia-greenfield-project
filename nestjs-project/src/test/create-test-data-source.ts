import { DataSource, EntitySchema, MigrationInterface } from 'typeorm';
import { configureTestDatabase, TEST_DATABASE } from './test-database';

interface TestDataSourceOptions {
  synchronize?: boolean;
  migrations?: (new () => MigrationInterface)[];
}

export function createTestDataSource(
  entities: (Function | string | EntitySchema<any>)[],
  options: TestDataSourceOptions = {},
): DataSource {
  const { synchronize = true, migrations } = options;
  configureTestDatabase(process.env);
  return new DataSource({
    type: 'postgres',
    host: process.env.DB_HOST ?? 'db',
    port: Number(process.env.DB_PORT ?? 5432),
    username: process.env.DB_USERNAME ?? 'streamtube',
    password: process.env.DB_PASSWORD ?? 'streamtube',
    database: TEST_DATABASE,
    entities,
    synchronize,
    ...(migrations !== undefined && { migrations, migrationsRun: false }),
  });
}

export async function cleanAllTables(dataSource: DataSource): Promise<void> {
  // A previous suite may have created tables outside this DataSource's entities.
  await dataSource.query(`
    DO $$
    BEGIN
      IF to_regclass('videos') IS NOT NULL THEN DELETE FROM "videos"; END IF;
      IF to_regclass('refresh_tokens') IS NOT NULL THEN DELETE FROM "refresh_tokens"; END IF;
      IF to_regclass('verification_tokens') IS NOT NULL THEN DELETE FROM "verification_tokens"; END IF;
    END $$;
  `);
  await dataSource.query('DELETE FROM "channels"');
  await dataSource.query('DELETE FROM "users"');
}
