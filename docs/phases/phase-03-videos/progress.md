# phase-03-videos — Progress

**Status:** in_progress
**SIs:** 2/11 completed

### SI-03.1 — Provisionar infraestrutura Docker para vídeos
- **Status:** completed
- **Tests:** 3 passing (`compose-services.integration-spec.ts`)
- **Observations:** none

### SI-03.2 — Persistir vídeos ligados ao canal
- **Status:** completed
- **Tests:** 7 passing (entity integration, migration integration, module compilation)
- **Observations:**
  - Applied the two existing migrations to the initially empty development database before generating `CreateVideos`, so the new migration contains only the `videos` table.
  - TypeORM CLI required `DB_HOST=db` and `DB_NAME=streamtube` for its one-off commands; the API Compose service does not currently set these values and the database config falls back to `localhost`. This pre-existing Docker configuration mismatch is a follow-up outside SI-03.2.

### SI-03.3 — Configurar storage S3 e fila BullMQ
- **Status:** pending
- **Tests:** pending
- **Observations:** none

### SI-03.4 — Iniciar upload e criar rascunho
- **Status:** pending
- **Tests:** pending
- **Observations:** none

### SI-03.5 — Gerar URLs assinadas para partes do upload
- **Status:** pending
- **Tests:** pending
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
