import databaseConfig from '../config/database.config';
import { createTestDataSource } from './create-test-data-source';

describe('Test database isolation (integration)', () => {
  it('connects to the same test database selected for AppModule', async () => {
    expect(databaseConfig().name).toBe('streamtube_test');
    const db = createTestDataSource([], { synchronize: false });
    await db.initialize();
    try {
      const rows = await db.query<{ name: string }[]>(
        'SELECT current_database() AS name',
      );
      expect(rows).toEqual([{ name: 'streamtube_test' }]);
    } finally {
      await db.destroy();
    }
  });
});
