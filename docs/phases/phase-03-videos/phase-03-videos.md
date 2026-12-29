---
kind: phase
name: phase-03-videos
test_specs_aware: true
sources_mtime:
  docs/phases/phase-03-videos/context.md: "2026-12-04T22:15:06.7213377Z"
  docs/phases/phase-03-videos/library-refs.md: "2026-12-08T11:32:05.2216883Z"
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-04T21:51:40.5116366Z"
  docs/project-plan.md: "2026-11-30T21:06:19.7780039Z"
  docs/phases/phase-01-configuracao-base/context.md: "2026-11-30T21:06:19.7616892Z"
  docs/phases/phase-02-auth/context.md: "2026-11-30T21:06:19.7780039Z"
  docs/phases/phase-02-auth-frontend/context.md: "2026-11-30T21:06:19.7678019Z"
  .agents/skills/testing-guide-nestjs-project/SKILL.md: "2026-12-03T10:19:59.8013028Z"
---

# Phase 03 — Upload e Processamento de Vídeos

## Objective

Entregar a base de backend e infraestrutura Docker para upload multipart de vídeos de até 10 GB, criação de rascunhos ligados a canais, processamento assíncrono com metadados e thumbnail, identificadores únicos e entrega por streaming ou download, mantendo o frontend fora do escopo.

---

## Step Implementations

### SI-03.1 — Provisionar infraestrutura Docker para vídeos

**Description:** Acrescentar storage, Redis e o processo de worker à rede Docker de desenvolvimento, com as imagens fixadas no `library-refs.md`.

**Technical actions:**

1. Atualizar `nestjs-project/compose.yaml` com o serviço `minio` usando `dappros/minio:RELEASE.2025-09-07T16-13-09Z`, volume persistente, portas locais e credenciais exclusivas de desenvolvimento; não usar nem espelhar `quay.io/minio/minio` (per `phase-03-videos/TD-01`).
2. Adicionar o serviço `redis` com `redis:8.12.1-alpine@sha256:87c61606a75b9881ae72965b6c1e3a6d676294877cad108035812c34b06b7434` e healthcheck (per `phase-03-videos/TD-03`).
3. Adicionar `video-worker` com imagem construída de `nestjs-project/Dockerfile.video-worker`, base `node:25.6.0-slim` e versão do pacote FFmpeg fixada na imagem; executar o entrypoint do worker definido em SI-03.8 (per `phase-03-videos/TD-05` e `TD-06`).
4. Configurar os serviços na rede Compose existente, usando `minio` e `redis` como hosts internos, healthchecks e `depends_on` com condição saudável; manter o endpoint público de storage separado do endpoint interno. Definir `MINIO_API_CORS_ALLOW_ORIGIN` no ambiente do serviço `minio` no Compose para as origens de desenvolvimento (valor local padrão `*`); não chamar `PutBucketCors`, pois CORS é habilitado por padrão no MinIO e as respostas CORS expõem `ETag` (per `library-refs.md`).

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| Compose de storage, fila e worker | Integration: subir os serviços reais; confirmar readiness, `minio version RELEASE.2025-09-07T16-13-09Z`, `redis-server --version` v=8.12.1, disponibilidade de FFmpeg/ffprobe e resolução DNS entre containers | `src/videos/compose-services.integration-spec.ts` |

**Dependencies:** none

**Acceptance criteria:**

- `docker compose config` valida a configuração e `docker compose up -d minio redis video-worker` inicia os três serviços.
- MinIO executa a release indicada; Redis executa v=8.12.1; o worker encontra `ffmpeg` e `ffprobe` no container.
- API e worker alcançam storage e Redis pelos nomes `minio` e `redis`; credenciais de desenvolvimento não são usadas para produção.

---

### SI-03.2 — Persistir vídeos ligados ao canal

**Description:** Criar a entidade e a migration reversível da tabela `videos`, vinculando cada rascunho ao canal proprietário.

**Technical actions:**

1. Criar `nestjs-project/src/videos/video.entity.ts` para a tabela `videos`, transcrevendo os campos e constraints de `## Technical Specifications → Data Model → Video`, com nome explícito de tabela e tipos de coluna explícitos (per `phase-03-videos/TD-07` e `TD-08`).
2. Adicionar a relação inversa `Channel.videos` e o lado dono `Video.channel` com `channel_id` explícito, sem mover criação de vídeo para `ChannelsService`.
3. Criar migration TypeORM com `up()` para tabela, FK `channels.id` e índices descritos no Data Model, e `down()` que remova os índices e a tabela.
4. Registrar `Video` no `VideosModule` e na configuração da CLI de migrations; preservar `synchronize: false`.

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `Video` e relação com `Channel` | Integration: constraints, defaults, FK e relação usando PostgreSQL real do Compose | `src/videos/video.entity.integration-spec.ts` |
| Migration `CreateVideos` | Integration: aplicar e reverter migration contra PostgreSQL real; verificar tabela, FK e índices | `src/database/migrations/create-videos.integration-spec.ts` |
| `VideosModule` | Unit: teste de compilação e resolução do módulo configurado | `src/videos/videos.module.spec.ts` |

**Dependencies:** none

**Acceptance criteria:**

- Aplicar a migration cria `videos` com todos os campos do Data Model e FK obrigatória para `channels.id`.
- Um `Video` não pode ser persistido sem canal existente nem sem `title`; UUID gerado identifica o vídeo de forma estável.
- Reverter a migration remove `videos` e seus índices sem deixar schema residual.

---

### SI-03.3 — Configurar storage S3 e fila BullMQ

**Description:** Preparar os módulos NestJS e conexões internos usados pela API e pelo worker para object storage e processamento assíncrono.

**Technical actions:**

1. Adicionar ao `nestjs-project/package.json` e lockfile `@aws-sdk/client-s3@3.1185.0`, `@aws-sdk/s3-request-presigner@3.1185.0`, `@nestjs/bullmq@11.0.5` e `bullmq@6.7.12`, conforme `library-refs.md`.
2. Criar configuração namespaced de storage com bucket privado, client interno em `http://minio:9000` e client separado com endpoint público para assinatura; usar path-style no cliente MinIO quando necessário (per `phase-03-videos/TD-01` e `TD-04`).
3. Criar `StorageModule` que exporte os clients e adaptador de storage para multipart, ListParts, abort, verificação de objeto e operações de leitura/escrita.
4. Criar `VideoQueueModule` com conexão em `redis:6379`, fila `video-processing` e providers compartilhados pela API e pelo worker (per `phase-03-videos/TD-03` e `TD-05`).

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `StorageModule` e `VideoQueueModule` | Unit: compilação NestJS com configuração real dos módulos e validação dos tokens/providers | `src/videos/video-infrastructure.module.spec.ts` |
| Adaptadores S3 e BullMQ | Integration: chamar MinIO e Redis reais do Compose, criar/abortar multipart de teste e publicar/consumir job de teste, sem substituir esses serviços por mocks | `src/videos/video-infrastructure.integration-spec.ts` |

**Dependencies:** SI-03.1 — serviços Compose necessários para conexão; SI-03.2 — entidades e módulo de vídeos

**Acceptance criteria:**

- API e worker conectam a MinIO pelo host interno `minio` e a Redis pelo host `redis`.
- Client público de assinatura produz hostname alcançável pelo cliente e URLs não são persistidas em `videos`.
- Teste de integração executa operações reais de storage e fila usando os containers Compose.

---

### SI-03.4 — Iniciar upload e criar rascunho

**Description:** Implementar o início autenticado de upload multipart, persistindo um rascunho ligado ao canal antes de devolver os dados de upload.

**Route:** POST /channels/:channelId/videos/uploads
**Test Specs:** see `nestjs-project/specs/channels-videos-uploads.plan.md`
**Authorization:** usuário autenticado que possui o canal

**Technical actions:**

1. Criar DTO e validação do `original_filename`, `content_type` e `size_bytes`, respeitando o máximo configurado de 10 GB.
2. Implementar `VideosService.startUpload` para validar propriedade do canal, gerar UUID estável, definir `title` com `original_filename`, `object_key` `videos/{videoId}/source` e `part_size_bytes` que respeite limite de 10.000 partes e mínimo de 5 MiB para partes não finais (per `phase-03-videos/TD-02`, `TD-07` e `TD-08`).
3. Inicializar multipart no MinIO privado e persistir `Video` em `draft` com `channel_id` e `multipart_upload_id`; abortar multipart se a persistência falhar.
4. Criar controller para retornar 201 com os campos definidos em `## Technical Specifications → API Contracts → POST /channels/:channelId/videos/uploads`.

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| Cálculo de `part_size_bytes` e criação de rascunho | Unit: limites de tamanho/partes, arquivo inválido e falha de persistência após multipart iniciado | `src/videos/videos.service.spec.ts` |
| `startUpload` | Integration: PostgreSQL e MinIO reais do Compose; iniciar multipart, conferir registro `draft`/`title`/FK e abortar upload em erro de persistência | `src/videos/videos.service.integration-spec.ts` |

**Dependencies:** SI-03.2 — entidade `Video`; SI-03.3 — storage e configuração

**Acceptance criteria:**

- `POST /channels/:channelId/videos/uploads` cria um `Video` em `draft`, com `title` igual a `original_filename`, FK para o canal e multipart ativo no MinIO.
- A resposta 201 inclui UUID, `upload_id`, `part_size_bytes` e chave canônica do objeto.
- Canal inexistente ou de outro usuário não cria draft nem deixa multipart aberto; arquivo acima do limite retorna `VIDEO_TOO_LARGE`.

---

### SI-03.5 — Gerar URLs assinadas para partes do upload

**Description:** Permitir que o proprietário retome a transferência direta ao storage obtendo URLs assinadas por parte.

**Route:** POST /videos/:videoId/uploads/parts
**Test Specs:** see `nestjs-project/specs/videos-uploads-parts.plan.md`
**Authorization:** usuário autenticado que possui o vídeo

**Technical actions:**

1. Validar lista única de `part_numbers` dentro da faixa calculada para o upload e rejeitar vídeo fora de `draft`.
2. Implementar geração de URL por `UploadPart` com o client de endpoint público, sem encaminhar bytes de vídeo pelo NestJS (per `phase-03-videos/TD-02` e `TD-04`).
3. Criar handler que devolva `parts` com `part_number`, `url` e `expires_in` conforme o API Contract.

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| Validação de partes e autorização | Unit: duplicidade, faixa inválida, vídeo ausente, não proprietário e estado inválido | `src/videos/upload-parts.service.spec.ts` |
| ETag da parte enviada | Integration: confirmar que o `ETag` da resposta do MinIO real chega ao cliente via CORS | `src/videos/upload-parts.integration-spec.ts` |

**Dependencies:** SI-03.4 — draft e multipart iniciados

**Acceptance criteria:**

- `POST /videos/:videoId/uploads/parts` devolve uma URL assinada para cada número válido solicitado.
- As URLs apontam para o endpoint público configurado; uma parte enviada por essa URL aparece no MinIO e tem seu `ETag` exposto ao cliente.
- Usuário sem propriedade, números duplicados/fora da faixa e status diferente de `draft` são rejeitados com os erros do API Contract.

---

### SI-03.6 — Listar partes e cancelar upload multipart

**Description:** Implementar consulta de partes já enviadas para retomada e cancelamento explícito com aborto do multipart no storage.

**Route:** GET /videos/:videoId/uploads/parts; DELETE /videos/:videoId/uploads
**Test Specs:** see `nestjs-project/specs/videos-upload-lifecycle.plan.md`
**Authorization:** usuário autenticado que possui o vídeo

**Technical actions:**

1. Implementar listagem das partes via `ListParts`, retornando `part_number`, `etag` e `size_bytes` em ordem crescente.
2. Implementar cancelamento que, quando `multipart_upload_id` estiver preenchido, execute `AbortMultipartUpload` no MinIO e só então atualize o vídeo para `error` com `failure_category` `UPLOAD_CANCELED`; quando `multipart_upload_id` já for `null` após o aborto de 24 horas, não chamar o storage e ainda marcar `error/UPLOAD_CANCELED` (per `phase-03-videos/TD-08`).
3. Retornar `UPLOAD_CANCELED` ao tentar retomar upload cancelado e `UPLOAD_EXPIRED` ao tentar retomar draft expirado; manter esses códigos distintos.
4. Expor os handlers GET e DELETE com autorização de proprietário e contratos definidos em `## Technical Specifications → API Contracts`.

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| Regras de retomada e cancelamento | Unit: estados válidos, usuário não proprietário, cancelado e expirado | `src/videos/upload-lifecycle.service.spec.ts` |
| Listagem e aborto multipart | Integration: MinIO e PostgreSQL reais do Compose; enviar partes, listar ETags/tamanhos, cancelar, confirmar aborto e persistência de `error/UPLOAD_CANCELED` | `src/videos/upload-lifecycle.integration-spec.ts` |

**Dependencies:** SI-03.2 — entidade e persistência; SI-03.3 — adaptador MinIO; SI-03.4 — criação do draft

**Acceptance criteria:**

- `GET /videos/:videoId/uploads/parts` lista as partes armazenadas em ordem e retorna lista vazia quando ainda não há partes.
- `DELETE /videos/:videoId/uploads` aborta o multipart real e persiste status `error` com `failure_category` `UPLOAD_CANCELED`.
- Quando `multipart_upload_id` é `null` após o aborto de 24 horas, `DELETE /videos/:videoId/uploads` não chama `AbortMultipartUpload`, marca `error/UPLOAD_CANCELED` e retorna 204.
- GET parts em upload cancelado retorna `UPLOAD_CANCELED`; em draft expirado retorna `UPLOAD_EXPIRED`; nenhum deles cria outro status.

---

### SI-03.7 — Concluir upload e enfileirar processamento

**Description:** Fechar multipart de forma idempotente, validar o objeto persistido e solicitar o processamento com garantia de reconciliação.

**Route:** POST /videos/:videoId/uploads/complete
**Test Specs:** see `nestjs-project/specs/videos-uploads-complete.plan.md`
**Authorization:** usuário autenticado que possui o vídeo

**Technical actions:**

1. Validar que `parts` é não vazia, ordenada por `part_number` crescente, sem duplicatas e com ETags.
2. Completar multipart no MinIO, verificar existência/tamanho do objeto e persistir `upload_completed_at`.
3. Atualizar para `processing` e publicar `video.process` com job ID determinístico derivado de `videoId`, preservando recuperação por reconciliação se Redis estiver indisponível (per `phase-03-videos/TD-08`).
4. Retornar 202 conforme o contrato; repetição da conclusão retorna estado atual sem criar job duplicado.

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| Conclusão e idempotência | Unit: validação de ETags, ordem, estado e decisão de reuso do job ID | `src/videos/complete-upload.service.spec.ts` |
| Integração de conclusão | Integration: PostgreSQL, MinIO e Redis reais do Compose; enviar partes por URLs reais, concluir objeto e verificar estado, `video.process` e deduplicação | `src/videos/complete-upload.integration-spec.ts` |

**Dependencies:** SI-03.2 — persistência; SI-03.3 — storage/fila; SI-03.4 — draft; SI-03.5 — URLs das partes

**Acceptance criteria:**

- Conclusão válida retorna 202 e muda o vídeo para `processing` depois de finalizar e verificar o objeto no MinIO.
- `video.process` contém `videoId`, `objectKey` e `thumbnailPrefix` do contrato e existe uma única vez por vídeo.
- Repetir conclusão não duplica o job; falha temporária de fila pode ser recuperada pela reconciliação sem perda do objeto concluído.

---

### SI-03.8 — Processar vídeos no worker dedicado

**Description:** Executar extração de metadados e thumbnail fora do processo HTTP, atualizando o ciclo de vida do vídeo conforme o resultado.

**Technical actions:**

1. Criar bootstrap de worker NestJS e processor BullMQ para o job `video.process`; adicionar script de execução usado pelo serviço `video-worker`.
2. Obter o objeto pelo endpoint interno `minio:9000`, usar `ffprobe` para extrair duração/metadados e `ffmpeg` para extrair um frame de thumbnail (per `phase-03-videos/TD-05` e `TD-06`).
3. Gravar thumbnail em `videos/{videoId}/thumbnails/{frameId}.jpg` e persistir `duration_seconds`, `source_metadata`, `thumbnail_object_key` e `processed_at`.
4. Manter status `processing` em falha transitória com tentativas limitadas e backoff exponencial; após sucesso dos dois writes marcar `ready`, e em erro terminal ou entrada inválida marcar `error` com `failure_category` segura (per `phase-03-videos/TD-08`).

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| Normalização de metadados e categoria de falha | Unit: payload ffprobe válido, entrada inválida e erro terminal sem expor detalhes internos | `src/videos/video-processor.service.spec.ts` |
| Processor `video.process` | Integration: executar API, Redis, MinIO e worker reais no Compose com fixture de vídeo; verificar metadados/thumbnail e estados `processing → ready` e `processing → error` | `src/videos/video-worker.integration-spec.ts` |

**Dependencies:** SI-03.1 — imagem e serviço worker; SI-03.2 — tabela `videos`; SI-03.3 — clients de storage/fila; SI-03.7 — publicação do job

**Acceptance criteria:**

- Um vídeo válido termina em `ready` somente após metadados e thumbnail estarem persistidos e legíveis no storage.
- Entrada inválida ou falha após tentativas limitadas termina em `error` com categoria segura; mensagens ou stack traces internos não são expostos.
- O consumo repetido do mesmo `videoId` não cria thumbnails duplicadas nem corrompe o estado final.

---

### SI-03.9 — Consultar vídeo e estado do processamento

**Description:** Expor ao proprietário os dados persistidos do vídeo e o estado atual do upload/processamento.

**Route:** GET /videos/:videoId
**Test Specs:** see `nestjs-project/specs/videos-get.plan.md`
**Authorization:** usuário autenticado que possui o canal do vídeo

**Technical actions:**

1. Implementar consulta de `Video` por UUID, incluindo relação de canal e `thumbnail_object_key` quando disponível (per `phase-03-videos/TD-07` e `TD-08`).
2. Verificar propriedade do canal e projetar apenas os campos do contrato, gerando URL assinada curta para thumbnail quando existir.
3. Criar controller GET que retorna status, `title`, metadados, falha segura e timestamps conforme `## Technical Specifications → API Contracts → GET /videos/:videoId`.

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| Consulta de vídeo | Integration: consultar dados/state com PostgreSQL real; verificar não encontrado, usuário não proprietário e campos nullable em cada estado | `src/videos/get-video.integration-spec.ts` |

**Dependencies:** SI-03.2 — entidade e migration; SI-03.4 — rascunho; SI-03.8 — atualização de estado e metadados

**Acceptance criteria:**

- Proprietário recebe `title`, status, metadados, `failure_category` segura e campos do contrato.
- Usuário não proprietário recebe `VIDEO_NOT_OWNED` e vídeo inexistente recebe `VIDEO_NOT_FOUND`.
- `thumbnail_url` só é incluída quando existe thumbnail e expira conforme a configuração de assinatura.

---

### SI-03.10 — Emitir links de streaming e download

**Description:** Fornecer URLs assinadas curtas para vídeos prontos, permitindo streaming por byte range e download como anexo direto do storage.

**Route:** GET /videos/:videoId/stream; GET /videos/:videoId/download
**Test Specs:** see `nestjs-project/specs/videos-delivery.plan.md`
**Authorization:** público; links são emitidos somente para vídeos `ready`

**Technical actions:**

1. Implementar consulta da chave de origem para vídeos `ready`; retornar `VIDEO_NOT_FOUND` somente quando o ID não existir e `VIDEO_NOT_READY` para vídeos existentes em `draft`, `processing` ou `error`.
2. Assinar `GetObject` com o client configurado para o endpoint público, incluindo `Content-Disposition: attachment` apenas na URL de download (per `phase-03-videos/TD-01`, `TD-04` e `TD-09`).
3. Criar handlers de streaming e download que retornem `url` e `expires_in`; manter os bytes fora do NestJS.

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| Links de playback e download | Integration: MinIO real do Compose; buscar URL assinada, solicitar byte range e verificar resposta; confirmar `Content-Disposition` na URL de download | `src/videos/video-delivery.integration-spec.ts` |

**Dependencies:** SI-03.2 — chave de objeto persistida; SI-03.3 — clients de assinatura; SI-03.8 — vídeo pronto

**Acceptance criteria:**

- Vídeo `ready` retorna link curto de streaming cujo objeto atende a requisição de byte range.
- Link de download retorna o mesmo objeto com `Content-Disposition: attachment` assinado.
- Vídeos em `draft`, `processing` ou `error` retornam `VIDEO_NOT_READY` (409); somente um ID inexistente retorna `VIDEO_NOT_FOUND` (404).

---

### SI-03.11 — Reconciliar uploads, fila e rascunhos expirados

**Description:** Recuperar jobs de processamento perdidos e executar a limpeza periódica configurável de multipart uploads e rascunhos incompletos.

**Technical actions:**

1. Registrar via BullMQ Job Scheduler um job recorrente `video.reconcile` com ID estável e intervalo configurável.
2. Implementar reconciliação idempotente no `VideoWorker`: re-enfileirar uploads concluídos sem job e, para multipart uploads incompletos com mais de 24 horas, abortar no MinIO, definir `multipart_upload_id` como `null` e manter o vídeo em `draft` até a expiração de 7 dias.
3. Abortar uploads de drafts sem conclusão após 7 dias configuráveis e atualizar status para `error` com `failure_category` `UPLOAD_EXPIRED`; preservar cancelados como `error/UPLOAD_CANCELED` (per `phase-03-videos/TD-08`).
4. Usar chamadas explícitas ao MinIO para abortar multipart; não configurar lifecycle `AbortIncompleteMultipartUpload`, que não é suportado.

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| Scheduler e processador `video.reconcile` | Integration: Redis, MinIO, PostgreSQL e worker reais no Compose; validar registro de scheduler estável, aborto multipart, expiração, recuperação de job perdido e preservação de `UPLOAD_CANCELED` | `src/videos/video-reconciliation.integration-spec.ts` |

**Dependencies:** SI-03.1 — serviços reais Compose; SI-03.2 — persistência; SI-03.3 — fila/storage; SI-03.7 — jobs de processamento; SI-03.8 — processor no worker

**Acceptance criteria:**

- Repetir `video.reconcile` não duplica jobs nem altera novamente um vídeo já reconciliado.
- Draft incompleto com idade superior ao limite configurado de 7 dias termina em status `error` e `failure_category` `UPLOAD_EXPIRED` após abortar no storage.
- Após 24 horas, multipart é abortado, `multipart_upload_id` fica `null` e o vídeo permanece `draft`; tentativas de retomar esse upload antes dos 7 dias retornam `INVALID_UPLOAD_STATE`.
- Upload cancelado permanece com `failure_category` `UPLOAD_CANCELED`; nenhuma limpeza cria novo valor de status.
- Upload concluído sem job pendente volta à fila e é processado pelo worker real.

---

## Technical Specifications

### Data Model

#### Video

| Field | Type | Constraints |
|-------|------|-------------|
| id | uuid | PK, generated at draft creation; stable public video identifier |
| title | varchar(255) | not null; initialized from `original_filename` when the draft is created; editable in a future phase |
| channel_id | uuid | FK → `channels.id`, not null |
| original_filename | varchar(255) | not null |
| content_type | varchar(255) | not null |
| size_bytes | bigint | not null, positive, no greater than configured maximum object size (10 GB) |
| object_key | varchar(1024) | not null; stable source key `videos/{videoId}/source` |
| multipart_upload_id | varchar(1024) | nullable until storage multipart upload is initialized |
| status | enum | not null; `draft`, `processing`, `ready`, `error` |
| duration_seconds | integer | nullable until processing succeeds |
| source_metadata | jsonb | nullable until processing succeeds; ffprobe output required by the playback contract |
| thumbnail_object_key | varchar(1024) | nullable until thumbnail generation succeeds; `videos/{videoId}/thumbnails/{frameId}.jpg` |
| failure_category | varchar(100) | nullable; safe category only, never raw internal error details |
| upload_completed_at | timestamptz | nullable until multipart completion succeeds |
| processed_at | timestamptz | nullable until metadata and thumbnail writes both succeed |
| created_at | timestamptz | not null, default now() |
| updated_at | timestamptz | not null, updated on mutation |

**Relations:** `Channel` has many `Video`; each `Video` belongs to exactly one `Channel` through the explicit `channel_id` foreign key.
**Indexes:** primary key on `id`; `(channel_id, created_at)` for channel-owned listing/lookup; `(status, updated_at)` for reconciliation scans.
**Lifecycle:** create as `draft`; completion moves it to `processing`; successful metadata and thumbnail writes move it to `ready`; invalid input, exhausted bounded retries, user cancellation, or an upload draft expiring after 7 days without completion move it to `error` with a safe `failure_category`. User-canceled drafts use `failure_category` `UPLOAD_CANCELED`; drafts expired after the configurable 7-day completion window use `UPLOAD_EXPIRED`. After 24 hours, reconciliation aborts an incomplete multipart upload, sets `multipart_upload_id` to `null`, and leaves the video in `draft` until the 7-day expiry; attempts to resume during this interval return `INVALID_UPLOAD_STATE`. Cancellation and expiration do not introduce another status. A UUID `id` is the single immutable identifier used by the API, object keys, and queue.

---

### API Contracts

**Error response format:** `{ statusCode: number, error: string, message: string | string[] }`; `error` contains the stable domain code, per the inherited phase-02-auth convention.

**Storage contract:** keep the bucket private and persist object keys, never expiring URLs. API/worker clients use the Docker service address `http://minio:9000`; a separate client signs browser-facing URLs against the public storage endpoint. The browser uploads parts directly to storage. MinIO enables CORS by default; configure allowed origins with `MINIO_API_CORS_ALLOW_ORIGIN` in Compose, and verify that the response `ETag` reaches the client.

#### POST /channels/:channelId/videos/uploads (SI-03.4)

**Request headers:**
- `Authorization: Bearer <access_token>`
- `Content-Type: application/json`

**Request body:**
- `original_filename`: string, required
- `content_type`: string, required
- `size_bytes`: integer, required; positive and no greater than the configured 10 GB maximum

**Response 201:**
- `id`: string (uuid), immutable video identifier
- `status`: `draft`
- `upload_id`: string, multipart upload identifier
- `part_size_bytes`: integer, chosen so the part count does not exceed 10,000 and every non-final part is at least 5 MiB
- `object_key`: string, canonical source key

**Error responses:**
- 400 `VALIDATION_ERROR`: malformed or missing fields
- 401 `UNAUTHORIZED`: missing or invalid access token
- 403 `CHANNEL_NOT_OWNED`: authenticated user does not own `channelId`
- 404 `CHANNEL_NOT_FOUND`: channel does not exist
- 413 `VIDEO_TOO_LARGE`: `size_bytes` exceeds the configured maximum
- 503 `STORAGE_UNAVAILABLE`: storage could not initialize the multipart upload

---

#### POST /videos/:videoId/uploads/parts (SI-03.5)

**Request headers:**
- `Authorization: Bearer <access_token>`
- `Content-Type: application/json`

**Request body:**
- `part_numbers`: array of integers, required; each requested part number must be within the upload's calculated range (maximum 10,000)

**Response 200:**
- `parts`: array of `{ part_number: integer, url: string, expires_in: integer }`; each URL is signed for one `UploadPart` request and targets the public storage endpoint

**Error responses:**
- 400 `VALIDATION_ERROR`: malformed or out-of-range part numbers
- 401 `UNAUTHORIZED`: missing or invalid access token
- 403 `VIDEO_NOT_OWNED`: authenticated user does not own the video's channel
- 404 `VIDEO_NOT_FOUND`: video ID does not exist
- 409 `INVALID_UPLOAD_STATE`: video is not in `draft` or `multipart_upload_id` is unavailable, including after the 24-hour multipart abort while the draft awaits 7-day expiry
- 409 `INVALID_UPLOAD_STATE`: video is already canceled (`error/UPLOAD_CANCELED`) or expired (`error/UPLOAD_EXPIRED`); neither upload can be resumed
- 503 `STORAGE_UNAVAILABLE`: URL signing failed

---

#### GET /videos/:videoId/uploads/parts (SI-03.6)

**Request headers:**
- `Authorization: Bearer <access_token>`

**Response 200:**
- `parts`: array of `{ part_number: integer, etag: string, size_bytes: integer }` for parts already received by storage, ordered by ascending `part_number`; empty array when no parts have been uploaded

This owner-only endpoint lists the multipart parts from storage so a client can resume an interrupted upload and later submit the complete ordered part list. If reconciliation aborted the multipart after 24 hours, the video remains `draft` with `multipart_upload_id` null until day 7, and this endpoint returns `INVALID_UPLOAD_STATE`.

**Error responses:**
- 401 `UNAUTHORIZED`: missing or invalid access token
- 403 `VIDEO_NOT_OWNED`: authenticated user does not own the video's channel
- 404 `VIDEO_NOT_FOUND`: video does not exist
- 409 `INVALID_UPLOAD_STATE`: video is not in `draft` or `multipart_upload_id` is null/unavailable, including after the 24-hour abort while the draft remains `draft` until day 7
- 409 `UPLOAD_CANCELED`: upload was canceled and cannot be resumed
- 409 `UPLOAD_EXPIRED`: draft has expired and cannot be resumed
- 503 `STORAGE_UNAVAILABLE`: listing parts failed

---

#### DELETE /videos/:videoId/uploads (SI-03.6)

**Request headers:**
- `Authorization: Bearer <access_token>`

**Response 204:** No content. If `multipart_upload_id` is present, the API aborts the multipart upload in storage before marking the video `error` with `failure_category` `UPLOAD_CANCELED`. If the ID is already `null` because reconciliation aborted the multipart after 24 hours, the API does not call `AbortMultipartUpload` and still marks the video `error/UPLOAD_CANCELED`.

**Error responses:**
- 401 `UNAUTHORIZED`: missing or invalid access token
- 403 `VIDEO_NOT_OWNED`: authenticated user does not own the video's channel
- 404 `VIDEO_NOT_FOUND`: video does not exist
- 409 `INVALID_UPLOAD_STATE`: video is not an incomplete `draft`
- 503 `STORAGE_UNAVAILABLE`: multipart upload could not be aborted

---

#### POST /videos/:videoId/uploads/complete (SI-03.7)

**Request headers:**
- `Authorization: Bearer <access_token>`
- `Content-Type: application/json`

**Request body:**
- `parts`: non-empty array of `{ part_number: integer, etag: string }`, ordered by ascending part number; ETags are taken from storage responses

**Response 202:**
- `id`: string (uuid)
- `status`: `processing`
- `message`: `Video upload completed; processing queued`

The API completes the multipart object, verifies the stored object and size, then durably enqueues one processing job. Repeated completion for an already completed video is idempotent and returns its current state without creating duplicate work.

**Error responses:**
- 400 `VALIDATION_ERROR`: malformed part list
- 401 `UNAUTHORIZED`: missing or invalid access token
- 403 `VIDEO_NOT_OWNED`: authenticated user does not own the video's channel
- 404 `VIDEO_NOT_FOUND`: video does not exist
- 409 `INVALID_UPLOAD_STATE`: upload cannot be completed from its current state
- 409 `INVALID_UPLOAD_STATE`: video is already canceled (`error/UPLOAD_CANCELED`) or expired (`error/UPLOAD_EXPIRED`)
- 422 `INVALID_MULTIPART_PARTS`: storage rejected the part sequence or ETags
- 503 `STORAGE_UNAVAILABLE`: completion or object verification failed
- 503 `QUEUE_UNAVAILABLE`: processing job could not be durably enqueued; reconciliation must recover the completed upload

---

#### GET /videos/:videoId (SI-03.9)

**Request headers:**
- `Authorization: Bearer <access_token>`

**Response 200:**
- `id`: string (uuid)
- `title`: string, initialized from `original_filename`; title editing is deferred to a future phase
- `channel_id`: string (uuid)
- `original_filename`: string
- `content_type`: string
- `size_bytes`: integer
- `status`: `draft` | `processing` | `ready` | `error`
- `duration_seconds`: integer | null
- `source_metadata`: object | null
- `thumbnail_url`: string | null, short-lived signed URL when a thumbnail exists
- `failure_category`: string | null, safe category only
- `created_at`: string (ISO-8601)
- `updated_at`: string (ISO-8601)

This management/status endpoint is restricted to the owning channel user. Public watch access is through the ready-video streaming/download link endpoints.

**Error responses:**
- 401 `UNAUTHORIZED`: missing or invalid access token
- 403 `VIDEO_NOT_OWNED`: authenticated user does not own the video's channel
- 404 `VIDEO_NOT_FOUND`: video does not exist

---

#### GET /videos/:videoId/stream (SI-03.10)

**Response 200:**
- `url`: string, short-lived signed `GetObject` URL for the source object, supporting byte-range GET requests
- `expires_in`: integer

The endpoint is public for videos in `ready` state. A client streams from the returned storage URL; video bytes do not pass through NestJS.

**Error responses:**
- 404 `VIDEO_NOT_FOUND`: video ID does not exist
- 409 `VIDEO_NOT_READY`: video exists with status `draft`, `processing` or `error`
- 503 `STORAGE_UNAVAILABLE`: URL signing failed

---

#### GET /videos/:videoId/download (SI-03.10)

**Response 200:**
- `url`: string, short-lived signed `GetObject` URL with `Content-Disposition: attachment` set on the signed request
- `expires_in`: integer

**Error responses:**
- 404 `VIDEO_NOT_FOUND`: video ID does not exist
- 409 `VIDEO_NOT_READY`: video exists with status `draft`, `processing` or `error`
- 503 `STORAGE_UNAVAILABLE`: URL signing failed

---

#### Validation Rules — Upload

| Field | Rule |
|-------|------|
| `original_filename` | Required, non-empty, maximum 255 characters |
| `title` | Initialized from `original_filename` at draft creation; required, maximum 255 characters; edits are deferred to a future phase |
| `content_type` | Required, non-empty; accepted video media types only |
| `size_bytes` | Positive integer, no greater than configured maximum object size of 10 GB |
| `part_numbers` | Positive integers, unique, and within the part count derived from `size_bytes` and `part_size_bytes` |
| `parts` | Non-empty, strictly ascending unique part numbers; each ETag is non-empty |
| `videoId` | Required UUID path parameter for part URL creation/listing, cancellation, completion, status, streaming, and download endpoints |
| `GET /videos/:videoId/uploads/parts` | No request body; response parts are storage-reported, sorted by `part_number` |
| `DELETE /videos/:videoId/uploads` | No request body; only an incomplete `draft` upload may be canceled |

---

### Authorization Matrix

| Endpoint | Anonymous | Authenticated | Owner |
|----------|-----------|---------------|-------|
| `POST /channels/:channelId/videos/uploads` | ✗ | ✓ | ✓ — channel owner |
| `POST /videos/:videoId/uploads/parts` | ✗ | ✓ | ✓ — channel owner |
| `GET /videos/:videoId/uploads/parts` | ✗ | ✓ | ✓ — channel owner |
| `DELETE /videos/:videoId/uploads` | ✗ | ✓ | ✓ — channel owner |
| `POST /videos/:videoId/uploads/complete` | ✗ | ✓ | ✓ — channel owner |
| `GET /videos/:videoId` | ✗ | ✓ | ✓ — channel owner |
| `GET /videos/:videoId/stream` | ✓ — ready videos | ✓ — ready videos | ✓ |
| `GET /videos/:videoId/download` | ✓ — ready videos | ✓ — ready videos | ✓ |

Streaming and download are public for every `ready` video; existing videos in `draft`, `processing` or `error` return `VIDEO_NOT_READY` (409), and only a nonexistent ID returns `VIDEO_NOT_FOUND` (404).

---

### Error Catalog

| errorCode | HTTP | Trigger |
|-----------|------|---------|
| `UNAUTHORIZED` | 401 | Protected upload or management endpoint has no valid access token |
| `CHANNEL_NOT_FOUND` | 404 | Upload initialization references a channel that does not exist |
| `CHANNEL_NOT_OWNED` | 403 | Caller attempts to initialize an upload for another user's channel |
| `VIDEO_NOT_FOUND` | 404 | Video ID does not exist |
| `VIDEO_NOT_OWNED` | 403 | Caller attempts to manage another user's video |
| `VIDEO_TOO_LARGE` | 413 | Upload exceeds configured 10 GB maximum |
| `INVALID_UPLOAD_STATE` | 409 | Multipart action is not valid for the video's current lifecycle state |
| `INVALID_MULTIPART_PARTS` | 422 | Object storage rejects the supplied multipart part sequence or ETags |
| `VIDEO_NOT_READY` | 409 | Streaming/download requested for an existing video in `draft`, `processing` or `error` |
| `UPLOAD_CANCELED` | 409 | A client attempts to resume a multipart upload canceled by the user; video status is `error` and `failure_category` is `UPLOAD_CANCELED` |
| `UPLOAD_EXPIRED` | 409 | A client attempts to resume a draft that passed its configurable 7-day completion window; video status is `error` and `failure_category` is `UPLOAD_EXPIRED` |
| `STORAGE_UNAVAILABLE` | 503 | MinIO cannot initialize/complete/verify an upload or sign a delivery URL |
| `QUEUE_UNAVAILABLE` | 503 | Completion cannot durably enqueue processing; reconciliation remains responsible for recovery |
| `VALIDATION_ERROR` | 400 | Request body or path parameters fail DTO validation |

---

### Events/Messages

#### `video.process`

**Queue:** BullMQ queue `video-processing`, stored in Redis. API and worker connect to Compose service `redis`; the queue uses `@nestjs/bullmq@11.0.5` and `bullmq@6.7.12`.

**Payload:**

```json
{
  "videoId": "uuid",
  "objectKey": "videos/{videoId}/source",
  "thumbnailPrefix": "videos/{videoId}/thumbnails/"
}
```

**Producer:** `VideosService` after multipart completion and object verification (per `phase-03-videos/TD-08`)
**Consumer:** dedicated `VideoWorker` process in the `video-worker` Compose service (per `phase-03-videos/TD-05`)
**Trigger:** first successful completion of a draft upload; deterministic BullMQ job ID derived from `videoId` prevents duplicate processing jobs.
**Delivery semantics:** at-least-once. Configure bounded attempts and exponential backoff; processing must be idempotent by `videoId`. Keep status `processing` for retryable failures; set `ready` only after metadata and thumbnail writes succeed; after retries are exhausted or input is invalid, set `error` with a safe failure category (per `phase-03-videos/TD-08`).
**Worker behavior:** fetch the source using the internal MinIO endpoint, inspect source metadata with `ffprobe`, extract a thumbnail with `ffmpeg`, store the thumbnail under the stable prefix, and persist processing results. No transcoding/HLS is in scope (per `phase-03-videos/TD-06` and `TD-09`).

---

#### `video.reconcile`

**Queue:** BullMQ queue `video-processing`.

**Payload:**

```json
{
  "kind": "reconcile-uploads",
  "triggeredAt": "ISO-8601 timestamp"
}
```

**Producer:** BullMQ Job Scheduler registered with stable scheduler ID and configurable cadence in SI-03.11 (per `phase-03-videos/TD-08`)
**Consumer:** `VideoWorker` reconciliation processor (per `phase-03-videos/TD-05`)
**Trigger:** recurring schedule; cadence is configuration, not a fixed interval in this phase.
**Delivery semantics:** at-least-once; reconciliation is idempotent. Abort incomplete multipart uploads older than configurable 24 hours, set `multipart_upload_id` to `null`, and keep the video in `draft`; upload-resume endpoints return `INVALID_UPLOAD_STATE` until the 7-day expiry. Drafts that have not completed within configurable 7 days are aborted in storage when applicable and moved to status `error` with `failure_category` `UPLOAD_EXPIRED`; user-canceled uploads are aborted and marked `error` with `failure_category` `UPLOAD_CANCELED`. Neither outcome introduces a new video status. Use explicit MinIO API calls because MinIO does not support `AbortIncompleteMultipartUpload` as a `PutBucketLifecycle` action. Re-enqueue completed uploads that lack processing work so queue outages cannot strand them (per `phase-03-videos/TD-08`).

---

## Dependency Map

```text
SI-03.1 (root — Compose infrastructure)
SI-03.2 (root — Video entity and migration)
└── SI-03.3 (depends on SI-03.1 + SI-03.2 — storage and queue modules)
    └── SI-03.4 (depends on SI-03.2 + SI-03.3 — create draft/upload)
        ├── SI-03.5 (depends on SI-03.4 — signed part URLs)
        │   └── SI-03.7 (depends on SI-03.2 + SI-03.3 + SI-03.4 + SI-03.5 — complete upload)
        │       └── SI-03.8 (depends on SI-03.1 + SI-03.2 + SI-03.3 + SI-03.7 — worker processing)
        │           ├── SI-03.9 (depends on SI-03.2 + SI-03.4 + SI-03.8 — video status)
        │           ├── SI-03.10 (depends on SI-03.2 + SI-03.3 + SI-03.8 — streaming/download)
        │           └── SI-03.11 (depends on SI-03.1 + SI-03.2 + SI-03.3 + SI-03.7 + SI-03.8 — reconciliation)
        └── SI-03.6 (depends on SI-03.2 + SI-03.3 + SI-03.4 — list parts/cancel upload)
```

---

## Deliverables

- [x] SI-03.1 — Provisionar infraestrutura Docker para vídeos
- [x] SI-03.2 — Persistir vídeos ligados ao canal
- [x] SI-03.3 — Configurar storage S3 e fila BullMQ
- [x] SI-03.4 — Iniciar upload e criar rascunho
- [x] SI-03.5 — Gerar URLs assinadas para partes do upload
- [x] SI-03.6 — Listar partes e cancelar upload multipart
- [x] SI-03.7 — Concluir upload e enfileirar processamento
- [x] SI-03.8 — Processar vídeos no worker dedicado
- [x] SI-03.9 — Consultar vídeo e estado do processamento
- [x] SI-03.10 — Emitir links de streaming e download
- [x] SI-03.11 — Reconciliar uploads, fila e rascunhos expirados

**Full test suites:**

- [x] API, MinIO, Redis, worker e PostgreSQL sobem e ficam prontos no Docker Compose (`cd nestjs-project && docker compose up -d nestjs-api minio redis video-worker`; verificar com `docker compose ps`).
- [x] Testes unitários e de integração passam com os serviços reais do Compose (`cd nestjs-project && docker compose exec nestjs-api npm test -- --runInBand`).
- [x] Suítes de integração de storage, fila e worker passam sem mocks dos serviços disponíveis no Compose (`cd nestjs-project && docker compose exec nestjs-api npm test -- --runInBand`).
- [x] Testes E2E passam (`cd nestjs-project && docker compose exec nestjs-api npm run test:e2e -- --runInBand`).
- [x] TypeScript compila sem erros (`cd nestjs-project && docker compose exec nestjs-api npx tsc --noEmit`).
- [x] ESLint termina com 0 erros e 3 avisos não bloqueantes (`cd nestjs-project && docker compose exec nestjs-api npx eslint . --no-fix`).
- [x] Build NestJS conclui (`cd nestjs-project && docker compose exec nestjs-api npm run build`).
