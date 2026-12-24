import { configureTestDatabase } from './test-database';

describe('configureTestDatabase', () => {
  it('sets both database names before application defaults load', () => {
    const env: NodeJS.ProcessEnv = {};
    configureTestDatabase(env);
    expect(env.DB_NAME).toBe('streamtube_test');
    expect(env.DB_DATABASE).toBe('streamtube_test');
    expect(env.DB_HOST).toBe('db');
  });

  it.each([
    { DB_NAME: 'streamtube' },
    { DB_DATABASE: 'streamtube' },
    { DB_NAME: 'streamtube_test', DB_DATABASE: 'other' },
    { DB_NAME: '' },
    { DB_HOST: 'other' },
    { DB_PORT: '5433' },
  ])('rejects %j without changing the environment', (env) => {
    const original = { ...env };
    expect(() => configureTestDatabase(env)).toThrow(
      'Unsafe test configuration',
    );
    expect(env).toEqual(original);
  });
});
