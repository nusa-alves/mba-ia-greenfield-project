export const TEST_DATABASE = 'streamtube_test';

const target = {
  DB_NAME: TEST_DATABASE,
  DB_DATABASE: TEST_DATABASE,
  DB_HOST: 'db',
  DB_PORT: '5432',
} as const;

export function configureTestDatabase(env: NodeJS.ProcessEnv): void {
  for (const [key, expected] of Object.entries(target)) {
    if (env[key] !== undefined && env[key] !== expected) {
      throw new Error(`Unsafe test configuration: ${key} must be ${expected}`);
    }
  }
  Object.assign(env, target);
}
