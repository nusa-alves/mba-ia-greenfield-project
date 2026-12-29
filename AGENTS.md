# AGENTS.md

## Project Overview

StreamTube — a video sharing platform (YouTube-like). Users can upload, manage, and publish videos. Anonymous users can watch freely; social features (comments, subscriptions, likes) require authentication.

More info in the project overview: [docs/project-plan.md](docs/project-plan.md)

## Repository Structure

This is a monorepo with two main areas:

- `nestjs-project/` — Backend API (NestJS 11, TypeScript, Express). Contains modules for users, channels, videos, comments, etc.
- `docs/` — Project documentation, architecture diagrams, and planning.
- `next-frontend/` (Next.js) — not yet initialized

## Architecture (C4 Container Diagram)

See `docs/diagrams/software-arch.mermaid` for the full diagram. Key containers:

- **Frontend** (Next.js) → calls API via REST, streams from Object Storage
- **API** (Nest.js) → business rules, auth, reads/writes DB, uploads to storage, publishes jobs to queue, sends emails
- **Video Worker** (FFmpeg) → consumes jobs from queue, processes videos, updates DB and storage
- **Database** (PostgreSQL) → users, channels, videos, comments, likes
- **Object Storage** (S3/MinIO) → video files and thumbnails
- **Message Queue** (BullMQ on Redis) → `video-processing`
- **Email Service** (SMTP) → account confirmation and password recovery

## Videos (Phase 03)

**NestJS is the control plane.** It checks ownership, creates the draft and multipart upload, signs part URLs, lists uploaded parts, and completes or cancels the upload. The client sends video bytes directly to MinIO and keeps each part number and ETag for completion. Streaming and download also use signed MinIO URLs.

### Routes and authorization

The phase has eight NestJS routes and one direct MinIO operation. Owner routes require a bearer JWT (`401 UNAUTHORIZED` without a valid token). The video owner is the owner of its channel.

- Invalid API inputs → `400 VALIDATION_ERROR`.
- Missing video → `404 VIDEO_NOT_FOUND`. Access to another owner's video on a protected route → `403 VIDEO_NOT_OWNED`.
- Storage failures during upload, signing, or delivery → `503 STORAGE_UNAVAILABLE`.

| Method and path | Access | Result | Other main errors |
|---|---|---|---|
| `POST /channels/:channelId/videos/uploads` | Channel owner | 201 — start multipart upload | 403 `CHANNEL_NOT_OWNED`, 404 `CHANNEL_NOT_FOUND`, 413 `VIDEO_TOO_LARGE` |
| `POST /videos/:videoId/uploads/parts` | Video owner | 200 — sign part URLs | 409 `INVALID_UPLOAD_STATE` |
| `PUT <signed part URL>` (MinIO) | Signed URL | 200 — upload one part and read its ETag | MinIO returns S3 errors directly |
| `GET /videos/:videoId/uploads/parts` | Video owner | 200 — list uploaded parts | 409 `INVALID_UPLOAD_STATE`, `UPLOAD_CANCELED`, or `UPLOAD_EXPIRED` |
| `DELETE /videos/:videoId/uploads` | Video owner | 204 — cancel draft | 409 `INVALID_UPLOAD_STATE` |
| `POST /videos/:videoId/uploads/complete` | Video owner | 202 — complete upload and enqueue processing | 409 `INVALID_UPLOAD_STATE`, 422 `INVALID_MULTIPART_PARTS`, 503 `QUEUE_UNAVAILABLE` |
| `GET /videos/:videoId` | Video owner | 200 — read metadata and processing status | Common API errors above |
| `GET /videos/:videoId/stream` | Public | 200 — signed streaming URL | 409 `VIDEO_NOT_READY` |
| `GET /videos/:videoId/download` | Public | 200 — signed download URL | 409 `VIDEO_NOT_READY` |

### Processing and reconciliation

- **`draft` → `processing`** — the API verifies the completed object and commits the state before adding `video.process` to the BullMQ queue `video-processing`. Use the video UUID as the job ID to prevent duplicates.
- **`processing` → `ready` or `error`** — the dedicated `video-worker` runs `ffprobe` for metadata and `ffmpeg` for the thumbnail. Invalid media sets `failure_category` to `INVALID_VIDEO`. Transient failures leave the video in `processing` during retries. Exhausting three attempts with exponential backoff sets `PROCESSING_FAILED`.
- **`draft` → `error`** — cancellation sets `UPLOAD_CANCELED`. Expiration sets `UPLOAD_EXPIRED`. These are failure categories, not additional statuses.
- **BullMQ Job Scheduler** — the worker calls `upsertJobScheduler` with the fixed ID `video.reconcile`. Each run requeues completed uploads in `processing` with no job. After 24 hours it aborts incomplete multipart uploads and clears `multipart_upload_id`. The video stays in `draft` and resume requests return `INVALID_UPLOAD_STATE`. After 7 days from draft creation it aborts any remaining upload, deletes the source object and expires the draft. Use explicit MinIO calls for cleanup. Canceled videos stay canceled.

### Docker Compose and configuration

Run from `nestjs-project/`. Compose starts PostgreSQL (`db`) and Mailpit (`mailpit`) as dependencies alongside the API, object storage, queue and worker.

```bash
docker compose up -d --build nestjs-api minio redis video-worker
```

| Service | Environment variables |
|---|---|
| API and worker — storage | `MINIO_ENDPOINT_INTERNAL` for service calls, `MINIO_ENDPOINT_PUBLIC` for client-facing signatures, `MINIO_BUCKET`, `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD` |
| `minio` | `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`, `MINIO_API_CORS_ALLOW_ORIGIN` |
| API and worker — queue | `REDIS_HOST` (`redis`), `REDIS_PORT` (6379) |
| `nestjs-api` | `VIDEO_MAX_SIZE_BYTES` (10,000,000,000 bytes) |
| `video-worker` | `VIDEO_RECONCILE_INTERVAL_MS` (900000), `VIDEO_MULTIPART_TTL_MS` (86400000), `VIDEO_DRAFT_TTL_MS` (604800000) |

### Testing and validation

- Run the worker integration tests against the real Compose worker. The suite uses `video-processing` and the worker's `streamtube` database, which must have the videos migration applied. Clean up only the records, objects and jobs created by the test. Never clear shared tables or queues.
- Isolate queue probes with unique queue names and reconciliation tests with unique Redis prefixes. The reconciliation suite checks the queued job without starting a media processor.
- Read `test/fixtures/sample.mp4` with `fs.readFileSync`. Keep `ffmpeg` and `ffprobe` in `video-worker`. The API container runs Jest.

```bash
# From nestjs-project/
docker compose exec nestjs-api npm test -- --runInBand  # unit + integration
docker compose exec nestjs-api npm run test:e2e -- --runInBand
docker compose exec nestjs-api npx tsc --noEmit
docker compose exec nestjs-api npm run build
docker compose exec nestjs-api npm run lint  # applies ESLint fixes
```

## Docker Networking

This project runs entirely in Docker containers. When configuring connections between services (database, cache, queue, etc.), **always use the Docker Compose service name** as the host — never `localhost` or `127.0.0.1`.

Inside a container, `localhost` refers to the container itself, not the host machine or other containers. Services communicate through the Docker Compose network using their service names (e.g., `db`, `nestjs-api`).

- **Correct:** `DB_HOST=db` (the Compose service name)
- **Wrong:** `DB_HOST=localhost`

This applies to all environment variables, configuration files, and code that references service hosts.

## Working Principles

- **Single Responsibility:** each module, service, and function should have a clear, focused responsibility. Re-evaluate adherence at every step — when a module starts owning logic or entities that are not its own (e.g., a service creating an entity from another domain), extract it immediately into the proper module instead of deferring to a later corrective task.
- **Type Safety:** Strict TypeScript usage across all layers.
- **Testing:** Strong emphasis on pyramid testing at all levels to ensure reliability and maintainability.
- **Code Quality:** Use ESLint and Prettier for consistent code style. Code reviews should focus on readability, maintainability, and adherence to best practices.
- **Documentation:** Comprehensive docs for architecture, setup, and troubleshooting in `docs/`.

## Definition of Done (Technical)

A change is only considered complete when **all** of the following pass:

1. The relevant test suite passes (unit + integration + e2e affected by the change).
2. The full test suite passes before finishing the task.
3. TypeScript compiles cleanly: `npx tsc --noEmit` exits with code 0. Compilation errors must never be left as debt for future tasks.
4. Lint passes: `npm run lint`.

If any of these fails, the task is not done — fix the underlying issue before declaring completion.


## Git Conventions

- **Main branch:** `main` — never commit directly to it
- Branches: `feature/*`, `bugfix/*`, `hotfix/*`, `docs/*`
- **Commits:** short, descriptive messages focused on the "why" of the change
- **Workflow:** Git Flow conventions. Two long-lived branches:
  - `main` — stable, production-ready code 
  - `dev` — integration branch; all feature/bugfix/hotfix branches start from `dev` and merge back into `dev`
  - When `dev` is stable, it is merged into `main`

## Testing Policy

Every change must be tested. During development, run only the tests related to the modified code. Before finishing, always run the full test suite to ensure nothing is broken.

## Scope Limits

- Work on **one feature, fix, or refactoring at a time** — do not mix scopes
- Do not include cosmetic changes (formatting, renaming) alongside functional changes
- If something out of scope comes up during work, note it as a separate task instead of acting on it
- Focus on the defined scope for each task to ensure clarity and maintainability of the codebase.
- If you identify a necessary change that is out of scope, create a new issue or task for it instead of including it in the current work.

## Agent Skill Usage

When working on any task (planning, implementing, debugging, refactoring, 
reviewing, etc.), decompose the request into its underlying subtasks and 
concerns, then identify which available skills match any of them and activate 
those skills.

## Library Documentation Lookup

Before implementing any feature, you MUST use the **context7** MCP tool to look up the relevant library APIs and official documentation.

Always:

- Check the installed library version in the project manifest
- Retrieve the corresponding documentation using context7
- Cross-reference APIs to avoid deprecated or incompatible patterns
- Follow the official documentation over training data

Skip documentation lookup only for trivial operations such as:

- Variable declarations
- Basic control flow
- Simple CRUD using established project patterns

If a library is involved and there is uncertainty, documentation lookup is mandatory.
If the documentation returned does not match the installed version, flag the discrepancy before proceeding.

## Codex: como esta fundação de IA está organizada

Este repositório foi construído para o Claude Code. A fundação foi portada para o Codex **sem alterar** os arquivos originais (`CLAUDE.md`, `.claude/`, `.mcp.json`), que continuam como referência. Mapeamento completo em `docs/ai-foundation-codex.md`.

- **Instruções:** este arquivo e os `AGENTS.md` de `nestjs-project/` e `next-frontend/` (equivalentes dos `CLAUDE.md`).
- **Skills do workflow** (`research`, `decide`, `plan-context`, `plan-validate`, `plan-resolve`, `plan-build`, `plan-pipeline`, `plan-test-specs`, `implement` etc.): `.agents/skills/`. Invoque com `$nome` (ex.: `$research`, `$implement 3`) ou escolha em `/skills`. Onde os textos dizem `/nome`, leia `$nome`.
- **Sub-agents de leitura** (`plan-reader`, `decisions-reader`, …): `.codex/agents/*.toml`, usados pelas skills; não precisam ser chamados diretamente.
- **MCP** (context7, postgres, figma): `.codex/config.toml`.
- **Rules por caminho:** o Codex não filtra regras por glob. Antes de criar/editar um arquivo, leia a rule correspondente da tabela abaixo (a tabela vale como se fosse o campo `paths:` do Claude Code).

### Equivalências usadas pelas skills

- `AskUserQuestion` → perguntar ao usuário no chat, com opções numeradas curtas, e esperar a resposta.
- `Agent` tool com `subagent_type: X` → acionar o custom agent `X` (`.codex/agents/X.toml`); `general-purpose` → `worker`; `Explore` → `explorer`. Sem subagents disponíveis, executar o procedimento do agent no próprio fluxo.
- Ferramentas `Read`/`Grep`/`Glob`/`Bash` → shell (`rg`, `rg --files`, `sed -n`) e `apply_patch`.
- `server:tool` (ex.: `context7:query-docs`) → ferramenta MCP `tool` do servidor `server`.

### Rules por caminho

| Ao editar arquivos que casam com | Leia antes |
|---|---|
| `nestjs-project/src/auth/**` | `.agents/rules/auth-jwt.md` — JWT and refresh-token rotation rules |
| `nestjs-project/src/**/*.ts` | `.agents/rules/nestjs-common-conventions.md` — NestJS common conventions |
| `nestjs-project/**/*.controller.ts` | `.agents/rules/nestjs-controllers.md` — Controller conventions — REST compliance, no silent errors, prefer exception filters over try/catch |
| `nestjs-project/**/*.dto.ts` | `.agents/rules/nestjs-dtos.md` — DTO conventions for input validation and data transfer |
| `nestjs-project/**/*.entity.ts` | `.agents/rules/nestjs-entities.md` — TypeORM entity conventions for database models |
| `nestjs-project/**/*.controller.ts`<br>`nestjs-project/**/*.guard.ts`<br>`nestjs-project/**/*.interceptor.ts`<br>`nestjs-project/**/*.pipe.ts`<br>`nestjs-project/**/*.filter.ts` | `.agents/rules/nestjs-layer-separation.md` — Layer separation — business logic belongs exclusively in services; controllers, guards, interceptors, pipes, and filters must delegate to services |
| `nestjs-project/src/**/*.module.ts` | `.agents/rules/nestjs-modules.md` — NestJS module structure conventions |
| `nestjs-project/**/*.service.ts` | `.agents/rules/nestjs-services.md` — Service layer error handling — errors must always propagate to upper layers |
| `nestjs-project/**/*.spec.ts`<br>`nestjs-project/**/*.integration-spec.ts`<br>`nestjs-project/**/*.e2e-spec.ts`<br>`nestjs-project/test/**` | `.agents/rules/nestjs-testing.md` — Testing conventions for NestJS unit, integration, and e2e tests |
| `next-frontend/app/api/**/route.ts`<br>`next-frontend/lib/api/**/*.ts` | `.agents/rules/next-frontend-bff-api.md` — BFF Route Handlers and the typed upstream client — OpenAPI-anchored wire-shape pipeline |
| `next-frontend/**/*.ts`<br>`next-frontend/**/*.tsx` | `.agents/rules/next-frontend-code-quality.md` — TypeScript strict, imports, RSC/client boundary, file naming, cn(), Next.js primitives, env access |
| `next-frontend/mocks/**`<br>`next-frontend/**/*.integration.test.ts`<br>`next-frontend/**/*.integration.test.tsx` | `.agents/rules/next-frontend-msw-mocks.md` — MSW handler typing convention + Route Handler integration test pattern (paths-anchored fixtures) |
| `next-frontend/**/__tests__/**`<br>`next-frontend/tests/**`<br>`next-frontend/**/*.test.ts`<br>`next-frontend/**/*.test.tsx`<br>`next-frontend/**/*.integration.test.ts`<br>`next-frontend/**/*.integration.test.tsx`<br>`next-frontend/**/*.e2e-spec.ts` | `.agents/rules/next-frontend-testing.md` — Test type routing, file placement, forbidden patterns (no real-network Vitest tests) |
| `next-frontend/components/**/*.tsx`<br>`next-frontend/app/**/*.tsx`<br>`next-frontend/app/**/*.css` | `.agents/rules/next-frontend-ui.md` — UI rules: design tokens (no hardcoding), shadcn primitive pattern, custom icon components |
| `nestjs-project/**/migrations/**`<br>`nestjs-project/**/*data-source.ts` | `.agents/rules/typeorm-migrations.md` — Database migration safety rules |
| `nestjs-project/src/**/*.service.ts`<br>`nestjs-project/src/**/*.repository.ts` | `.agents/rules/typeorm-queries.md` — TypeORM query pitfalls — silent footguns when reading/writing through repositories |
| `nestjs-project/src/**/*.ts`<br>`nestjs-project/test/**/*.ts` | `.agents/rules/typescript-strict.md` — TypeScript strictness rules — keep tsc --noEmit clean at all times |
