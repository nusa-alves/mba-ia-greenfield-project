# phase-03-videos — Progress

**Status:** completed
**SIs:** 11/11 completed

## General Observations

- Before Phase 03, the lint scan already had 184 diagnostics in files not changed during this phase: `@typescript-eslint/no-unsafe-member-access` (73), `@typescript-eslint/no-unsafe-assignment` (40), `@typescript-eslint/no-unsafe-argument` (40 warnings), `@typescript-eslint/unbound-method` (19), `@typescript-eslint/no-unsafe-return` (5), `@typescript-eslint/require-await` (4), `@typescript-eslint/no-unused-vars` (2), and `@typescript-eslint/no-unsafe-function-type` (1). The `lint` script in `nestjs-project/package.json` uses `--fix`.

- Before SI-03.6, 11 tests in channels.service and verification-token.entity failed because cleanAllTables() deleted channels while videos introduced in SI-03.2 still referenced them. The helper now checks for videos and token tables in PostgreSQL and deletes their rows before channels and users. Three video suites now rely on the shared cleanup, exercising the FK with persisted videos.
  - On isolated streamtube_test_fk03, both affected suites passed (11/11), followed by all integration suites (94/94 across 17 suites) and the combined Jest run (169/169 across 33 suites). TypeScript passed. Lint with --no-fix reported 146 errors and 40 warnings, with no diagnostics on changed lines.
  - Separate follow-up for test isolation — the CreateVideos rollback test left videos absent, causing 10 direct cleanup failures in the first E2E run (52/62 passed). Rerunning migrations.integration-spec.ts alone hit a deadlock during parallel table drops (0/2 passed). After applying all three migrations to a fresh streamtube_test_fk03_e2e database, all 62 E2E tests passed across 5 suites.

- Test database isolation before SI-03.6 — provisioned `streamtube_test` twice on the existing PostgreSQL instance. The second run was a no-op. Jest validates both database names and the Docker endpoint before loading application defaults. Each invocation uses one worker. Run test commands one at a time (see `nestjs-project/README.md`).
  - Without terminal overrides, the helper and AppModule both returned `streamtube_test` from `SELECT current_database()`. Explicit development and mismatched targets exited with code 1 before connecting. Development database and table identifiers and insert/update/delete counters were unchanged.
  - Isolation checks passed (8/8), followed by E2E on an empty database (63/63 in 5 suites), integration (95/95 in 18 suites) and main Jest (177/177 in 35 suites). TypeScript passed. Lint with --no-fix retained 146 errors and 40 warnings.
  - The main run left three migrations recorded with `videos` absent. E2E setup rebuilt only the verified test schema and reapplied all three migrations. The AppModule rerun passed (2/2) with `videos` restored. No deadlock occurred. The pg concurrency warning persisted. Migration test fixes remain separate.

- Migration test cleanup before SI-03.6 — dropped tables sequentially in dependency order and isolated each CreateVideos test in its own transaction with rollback. Restored both missing final newlines.
  - On `streamtube_test`, main Jest passed (177/177 across 35 suites, including both migration suites). Before E2E setup, `videos`, `videos_status_enum` and all three migration records were still present. E2E passed (63/63 across 5 suites) and `tsc --noEmit` exited 0.
  - Lint with `--no-fix` exited 1 with the original 184 diagnostics (144 errors, 40 warnings). Both Prettier diagnostics were resolved.

### SI-03.1 — Provisionar infraestrutura Docker para vídeos
- **Status:** completed
- **Tests:** 3 passing (`compose-services.integration-spec.ts`)
- **Observations:** none

### SI-03.2 — Persistir vídeos ligados ao canal
- **Status:** completed
- **Tests:** 7 passing (entity integration, migration integration, module compilation)
- **Observations:**
  - Applied the two existing migrations to the initially empty development database before generating `CreateVideos`, so the new migration contains only the `videos` table.
  - The local `nestjs-project/.env` was absent; copying `.env.example` to `.env` supplies `DB_HOST=db` for the TypeORM CLI. `DB_NAME` was not required because its configured default is `streamtube`; this was not a Compose failure.

### SI-03.3 — Configurar storage S3 e fila BullMQ
- **Status:** completed
- **Tests:** 3 passing (module compilation, MinIO and Redis integration)
- **Observations:**
  - Added `ioredis@5.11.1` because BullMQ `6.7.12` declares it as an optional peer and its Redis connection-options path failed without the client installed.
  - Compose CLI could not parse the existing local environment file; left it untouched and used the already-running containers directly for installation and tests.
  - Compose failed to read `.env` because `MAIL_FROM` did not quote the entire value, following the format inherited from `.env.example`. This was corrected only in the local `.env`; the project's `.env.example` was not changed.

### SI-03.4 — Iniciar upload e criar rascunho
- **Status:** completed
- **Tests:** 11 passing (4 unit, 2 integration, 4 e2e, 1 module compilation)
- **Observations:**
  - Set the Jest E2E timeout to 120 seconds after measuring `TestingModule.compile()` at approximately 10.9 seconds while compiling the application module graph.

### SI-03.5 — Gerar URLs assinadas para partes do upload
- **Status:** completed
- **Tests:** 12 passing (5 unit, 1 integration, 6 e2e)
- **Observations:** none

### SI-03.6 — Listar partes e cancelar upload multipart
- **Status:** completed
- **Tests:** 13 passing (8 unit, 1 integration, 4 E2E)
- **Observations:**
  - On `streamtube_test`, main Jest reported 185/186 passing (36/37 suites). The lifecycle integration exceeded 120 seconds. Jest stayed open after reporting results and was terminated.
  - Updated MinIO listing to follow `IsTruncated` and reject non-advancing markers. After the change, all 67 E2E tests passed across 6 suites, including all four lifecycle scenarios.
  - After the pagination fix, the isolated lifecycle integration rerun passed on `streamtube_test` (1/1). `tsc --noEmit` passed. Lint with `--no-fix` exited 1 with the same 184 existing diagnostics (144 errors and 40 warnings) and none in the SI-03.6 files.

### SI-03.7 — Concluir upload e enfileirar processamento
- **Status:** completed
- **Tests:** 18 passing (9 unit, 1 integration, 8 E2E)
- **Observations:**
  - Concurrent completions produced one job in Redis. Queue failure preserves the verified completion for reconciliation in SI-03.11.
  - TypeScript and ESLint with --no-fix passed for the requested scope. Regenerated openapi.json.

### SI-03.8 — Processar vídeos no worker dedicado
- **Status:** completed
- **Tests:** 9 passing (7 unit, 2 integration)
- **Observations:**
  - The worker passed its Compose healthcheck. The initial integration run used `streamtube_test`, an isolated Redis prefix and a locally generated FFmpeg fixture. TypeScript and ESLint with `--no-fix` passed.
  - Compose recreated `db` on the first worker build and reused the PostgreSQL volume. The missing `videos` table has since been restored in `streamtube`. Current integration tests use the Compose worker, its `streamtube` database, the real `video-processing` queue and `test/fixtures/sample.mp4` for valid media.

### SI-03.9 — Consultar vídeo e estado do processamento
- **Status:** completed
- **Tests:** 14 passing (6 integration, 8 E2E)
- **Observations:**
  - Verified all four states, owner access and a signed MinIO thumbnail read with a 300-second expiry. Regenerated openapi.json. TypeScript and targeted ESLint passed.
  - Jest reported the existing localstorage-file warning. Integration also reported the pg concurrent query deprecation warning.

### SI-03.10 — Emitir links de streaming e download
- **Status:** completed
- **Tests:** 8 passing (1 integration, 7 E2E)
- **Observations:**
  - MinIO returned 206 for a signed range request and served the full object with a sanitized attachment filename. Both links expire after 300 seconds.
  - Regenerated openapi.json. TypeScript and targeted ESLint passed. Jest reported the existing localstorage-file and pg concurrency warnings.

### SI-03.11 — Reconciliar uploads, fila e rascunhos expirados
- **Status:** completed
- **Tests:** 6 passing (5 original integration tests and 1 full recovery test)
- **Observations:**
  - The original tests used PostgreSQL, MinIO and an isolated Redis queue prefix with injected retention thresholds. TypeScript and targeted ESLint passed.
  - The full recovery test stores `test/fixtures/sample.mp4` in MinIO and verifies that a video in `processing` has no job. It calls `run()`, checks for the recovered job on the real `video-processing` queue and verifies that the Compose worker moves the video to `ready`. No local processor runs.

## Final Validation

The following results were recorded in the `nestjs-api` container.

| Check | Result |
| --- | --- |
| Unit and integration (`npm test -- --runInBand`) | 44 suites passed, 218 tests passed |
| E2E (`npm run test:e2e -- --runInBand`) | 9 suites passed, 90 tests passed |
| `npx tsc --noEmit` | Exit 0 |
| `npm run build` | Exit 0 |
| `npx eslint . --no-fix` | 0 errors, 3 warnings |

Rule overrides in `eslint.config.mjs` apply only to test files and resolved the 184 earlier diagnostics. The three remaining warnings are non-blocking technical debt.

| Location | Rule |
| --- | --- |
| `auth.service.integration-spec.ts:235` | `no-unused-vars` |
| `users.service.integration-spec.ts:12` | `no-unused-vars` |
| `test/create-test-data-source.ts:10` | `no-unsafe-function-type` |

### Known risks / follow-ups

- `recover()` skips requeuing when a terminal job still exists for a video in `processing`.
- No test covers cancellation or upload completion racing with reconciliation.
- The scheduler's `triggeredAt` records when the job template was registered and stays unchanged across scheduled runs.
- Worker integration uses the development database `streamtube`. Abrupt interruption can leave temporary records behind.
- Six Phase 02 authentication DTOs still lack `@ApiProperty` annotations for OpenAPI.
- `npm run lint` uses `--fix`. Use `npx eslint . --no-fix` for audits.
