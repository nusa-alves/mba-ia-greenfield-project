# phase-03-videos — Progress

**Status:** in_progress
**SIs:** 5/11 completed

## General Observations

- Before Phase 03, the lint scan already had 184 diagnostics in files not changed during this phase: `@typescript-eslint/no-unsafe-member-access` (73), `@typescript-eslint/no-unsafe-assignment` (40), `@typescript-eslint/no-unsafe-argument` (40 warnings), `@typescript-eslint/unbound-method` (19), `@typescript-eslint/no-unsafe-return` (5), `@typescript-eslint/require-await` (4), `@typescript-eslint/no-unused-vars` (2), and `@typescript-eslint/no-unsafe-function-type` (1). The `lint` script in `nestjs-project/package.json` uses `--fix`.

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
- **Status:** pending
- **Tests:** pending
- **Observations:** none

### SI-03.7 — Concluir upload e enfileirar processamento
- **Status:** pending
- **Tests:** pending
- **Observations:** none

### SI-03.8 — Processar vídeos no worker dedicado
- **Status:** pending
- **Tests:** pending
- **Observations:** none

### SI-03.9 — Consultar vídeo e estado do processamento
- **Status:** pending
- **Tests:** pending
- **Observations:** none

### SI-03.10 — Emitir links de streaming e download
- **Status:** pending
- **Tests:** pending
- **Observations:** none

### SI-03.11 — Reconciliar uploads, fila e rascunhos expirados
- **Status:** pending
- **Tests:** pending
- **Observations:** none
