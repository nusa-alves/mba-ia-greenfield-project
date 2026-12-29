// @ts-check
import eslint from '@eslint/js';
import eslintPluginPrettierRecommended from 'eslint-plugin-prettier/recommended';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['eslint.config.mjs', 'docker/video-worker-healthcheck.mjs'],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  eslintPluginPrettierRecommended,
  {
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.jest,
      },
      sourceType: 'commonjs',
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-floating-promises': 'warn',
      '@typescript-eslint/no-unsafe-argument': 'warn',
      "prettier/prettier": ["error", { endOfLine: "auto" }],
    },
  },
  {
    // Jest mocks, spies and assertions use dynamic values and method references.
    files: ['**/*.spec.ts', '**/*.integration-spec.ts', 'test/**/*.ts'],
    rules: {
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      '@typescript-eslint/unbound-method': 'off',
    },
  },
  {
    // Email spies capture tokens synchronously but must return promises.
    files: ['src/auth/auth.service.integration-spec.ts', 'test/auth.e2e-spec.ts'],
    rules: { '@typescript-eslint/require-await': 'off' },
  },
  // Keep existing test cleanup issues visible until the affected files are fixed.
  {
    files: [
      'src/auth/auth.service.integration-spec.ts',
      'src/users/users.service.integration-spec.ts',
    ],
    rules: { '@typescript-eslint/no-unused-vars': 'warn' },
  },
  {
    files: ['src/test/create-test-data-source.ts'],
    rules: { '@typescript-eslint/no-unsafe-function-type': 'warn' },
  },
);
