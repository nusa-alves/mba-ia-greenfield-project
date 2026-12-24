import '../src/test/setup-env';
import { CreateUsersAndChannels1775687773260 } from '../src/database/migrations/1775687773260-CreateUsersAndChannels';
import { CreateAuthTokens1777579850478 } from '../src/database/migrations/1777579850478-CreateAuthTokens';
import { CreateVideos1797338613500 } from '../src/database/migrations/1797338613500-CreateVideos';
import { createTestDataSource } from '../src/test/create-test-data-source';
import { TEST_DATABASE } from '../src/test/test-database';

export default async function prepareE2e(): Promise<void> {
  const db = createTestDataSource([], {
    synchronize: false,
    migrations: [
      CreateUsersAndChannels1775687773260,
      CreateAuthTokens1777579850478,
      CreateVideos1797338613500,
    ],
  });
  await db.initialize();
  try {
    const [row] = await db.query<{ name: string }[]>(
      'SELECT current_database() AS name',
    );
    if (row?.name !== TEST_DATABASE) {
      throw new Error('Refusing to reset the schema outside the test database');
    }
    // Integration tests can leave tables and migration history out of sync.
    await db.query(
      'DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public',
    );
    await db.query('CREATE EXTENSION IF NOT EXISTS "uuid-ossp"');
    await db.runMigrations();
  } finally {
    await db.destroy();
  }
}
