---
kind: phase
name: phase-03-videos
sources_mtime:
  docs/project-plan.md: "2026-11-30T21:06:19.7780039Z"
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-04T21:51:40.5116366Z"
  docs/phases/phase-01-configuracao-base/context.md: "2026-11-30T21:06:19.7616892Z"
  docs/phases/phase-02-auth/context.md: "2026-11-30T21:06:19.7780039Z"
  docs/phases/phase-02-auth-frontend/context.md: "2026-11-30T21:06:19.7678019Z"
  .agents/skills/testing-guide-nestjs-project/SKILL.md: "2026-12-03T10:19:59.8013028Z"
---

# phase-03-videos — Context

## Scope

**Phase name:** Upload e Processamento de Vídeos

**Capabilities** (literal, `docs/project-plan.md`):

- Serviço de armazenamento de arquivos (vídeos e thumbnails)
- Serviço de processamento em segundo plano (filas)
- Upload de vídeos com suporte a arquivos de até 10GB sem impacto na performance
- Pré-cadastro automático do vídeo como rascunho ao iniciar o upload
- Processamento automático do vídeo após upload (extração de duração e metadados)
- Geração automática de thumbnail a partir de um frame do vídeo
- URL única por vídeo, sem conflito com outros vídeos
- Reprodução via streaming (sem necessidade de download completo)
- Download do vídeo pelo usuário

**Out of scope:** Next.js frontend.
**Deliverables:** upload de até 10GB funcional, processamento automático do vídeo, streaming funcionando, URLs únicas geradas.
**Affected subprojects:** `nestjs-project`, worker e infraestrutura Docker.
**Deferred subprojects:** `next-frontend`.
**Sequencing notes:** Depende de Fase 01 e Fase 02.

**Neighbors (for boundary detection only):**

- **Phase 02:** Fluxo completo de criação de conta, confirmação por e-mail, login, logout e recuperação de senha.
- **Phase 04:** Edição das informações do vídeo, fluxo de rascunho e publicação, painel de administração do canal e página pública.

## Decisions Index

| Ref | Source | Scope | Topic | Status | Decision | Libraries |
|-----|--------|-------|-------|--------|----------|-----------|
| phase-03-videos/TD-01 | phase | Backend | Object Storage Provider and Environment Parity | decided | C | — |
| phase-03-videos/TD-02 | phase | Backend | Resumable Upload Protocol for Files up to 10 GB | decided | A | — |
| phase-03-videos/TD-03 | phase | Backend | Background Video Job Queue | decided | A | — |
| phase-03-videos/TD-04 | phase | Backend | Video Object Delivery Addresses | decided | B | — |
| phase-03-videos/TD-05 | phase | Backend | Video Worker Runtime Isolation | decided | C | — |
| phase-03-videos/TD-06 | phase | Backend | Video Metadata and Thumbnail Processing Toolchain | decided | A | — |
| phase-03-videos/TD-07 | phase | Backend | Unique Public Video URL Identifier | decided | A | — |
| phase-03-videos/TD-08 | phase | Backend | Upload Completion, Video Status Lifecycle, and Processing Failure Policy | decided | A | — |
| phase-03-videos/TD-09 | phase | Backend | Streaming and Download Delivery Format | decided | A | — |

_Source files:_

- phase-03-videos — `docs/decisions/technical-decisions-phase-03-videos.md` (scope_type: phase)

## Capability Coverage

| Capability (from project-plan.md) | Covered by |
|-----------------------------------|------------|
| Serviço de armazenamento de arquivos (vídeos e thumbnails) | phase-03-videos/TD-01, phase-03-videos/TD-04 |
| Serviço de processamento em segundo plano (filas) | phase-03-videos/TD-03, phase-03-videos/TD-05 |
| Upload de vídeos com suporte a arquivos de até 10GB sem impacto na performance | phase-03-videos/TD-02, phase-03-videos/TD-08 |
| Pré-cadastro automático do vídeo como rascunho ao iniciar o upload | phase-03-videos/TD-08 |
| Processamento automático do vídeo após upload (extração de duração e metadados) | phase-03-videos/TD-06, phase-03-videos/TD-08 |
| Geração automática de thumbnail a partir de um frame do vídeo | phase-03-videos/TD-06, phase-03-videos/TD-08 |
| URL única por vídeo, sem conflito com outros vídeos | phase-03-videos/TD-07 |
| Reprodução via streaming (sem necessidade de download completo) | phase-03-videos/TD-04, phase-03-videos/TD-09 |
| Download do vídeo pelo usuário | phase-03-videos/TD-04, phase-03-videos/TD-09 |

## Decisions Detail

### phase-03-videos/TD-01

**Recommendation:** it fits the Docker-first development setup while avoiding ownership of production object-storage operations. Use an internal endpoint such as `http://minio:9000` for API/worker operations and a separately configured, publicly reachable endpoint (for example, `http://localhost:<published-port>` in local development) when signing client-facing URLs; the signed host must be reachable by the client and must not be rewritten after signing.
**Bucket and key organization:** Use a private bucket per environment and stable prefixes for source videos and generated thumbnails, such as `videos/{videoId}/source` and `videos/{videoId}/thumbnails/{frameId}.jpg`. Keep the canonical video ID and object keys in the database; do not persist time-limited signed URLs as identifiers. Generate signed playback/download URLs when needed.
**Libraries:** —

### phase-03-videos/TD-02

**Recommendation:** it sends file data directly to object storage while retaining NestJS as the authorization and lifecycle control plane, matching the 10 GB performance goal without loading the API process with file bytes.
**Multipart sizing constraint:** S3 permits at most 10,000 parts per upload; each non-final part must be at least 5 MiB, while the final part may be smaller. A 10 GB object needs about 1,908 parts at 5 MiB for decimal GB (2,048 if interpreted as 10 GiB), within the limit. Choose part size so `ceil(maximum object size / part size) <= 10,000`; increase it if the configured maximum grows.
**Libraries:** —

### phase-03-videos/TD-03

**Recommendation:** NestJS documents BullMQ as its actively developed queue integration, and the video's CPU-heavy work benefits from independently scalable workers; the cost is operating Redis in addition to PostgreSQL.
**Libraries:** —

### phase-03-videos/TD-04

**Recommendation:** it keeps API and worker operations on Docker DNS while producing signed URLs for clients from the correct public host; it also avoids routing video bytes through NestJS.
**Libraries:** —

### phase-03-videos/TD-05

**Recommendation:** a dedicated worker container isolates FFmpeg CPU and memory use from API requests and matches the existing container architecture, while allowing both roles to share the NestJS codebase and Docker network.
**Libraries:** —

### phase-03-videos/TD-06

**Recommendation:** it fits the architecture's dedicated FFmpeg worker, avoids sending very large media through another service, and keeps the requested metadata and thumbnail outputs under project control.
**Libraries:** —

### phase-03-videos/TD-07

**Recommendation:** an immutable UUID generated at draft creation gives the API, object keys, and queue a single stable identity without title coupling or coordination across instances.
**Libraries:** —

### phase-03-videos/TD-08

**Recommendation:** the API already owns upload authorization and draft creation, so an explicit completion handshake gives a clear point to verify the stored object and enqueue an idempotent job. Keep the video `processing` during bounded transient retries, set `ready` only after both metadata and thumbnail writes succeed, and set `error` with a safe failure category after retries are exhausted or input is invalid. Use durable enqueue/reconciliation so a queue outage cannot silently strand a completed upload. Abort incomplete multipart uploads after 24 hours and expire drafts after 7 days without completion, with both periods configurable.
**Libraries:** —

### phase-03-videos/TD-09

**Recommendation:** it meets the streaming and download requirements with the existing object-storage delivery model and avoids adding transcoding scope. Use byte-range-capable GET delivery for playback and set `Content-Disposition: attachment` for downloads. Playback remains limited by each browser's container/codec support; broad compatibility would require a later transcoding/HLS decision.
**Libraries:** —

## Inherited Decisions Detail

### phase-01-configuracao-base/TD-01

**Recommendation:** Option A (@nestjs/config) — Official, core-team-maintained, guaranteed NestJS 11 compatibility. The `registerAs()` factory pattern solves the TypeORM CLI sharing problem: the factory function can be imported as a plain function by `data-source.ts` while also serving as a DI injection token inside NestJS. Building a custom module recreates solved functionality; third-party packages carry maintenance risk.
**Libraries:** `@nestjs/config@^4.x`

### phase-01-configuracao-base/TD-02

**Recommendation:** Option A (Joi) — First-class integration with `@nestjs/config` via `validationSchema`, requiring zero custom wiring. Handles string-to-number coercion natively. Using a different tool for env validation vs. request validation is reasonable — env config is validated once at startup, DTOs are validated per-request. Zod is elegant but adds a third validation paradigm to the project.
**Libraries:** `joi@^17.x`

### phase-01-configuracao-base/TD-03

**Recommendation:** Option B (Namespaced/grouped with registerAs) — The project roadmap explicitly calls for auth, email, and storage in upcoming phases. Namespaced configs provide clear file boundaries per domain, typed injection via `ConfigType<typeof databaseConfig>`, and natural scalability. The `registerAs()` factory is dual-purpose: DI token inside NestJS and plain importable function for `data-source.ts`. Initial files for Phase 01: `src/config/database.config.ts`, `src/config/app.config.ts`.
**Libraries:** —

### phase-01-configuracao-base/TD-04

**Recommendation:** Option A (Shared registerAs factory) — Natural outcome of choosing `@nestjs/config` with `registerAs`. The factory is already callable by design. `data-source.ts` imports it, calls `dotenv.config()`, then calls the factory. Zero duplication, minimal code, no extra abstraction.
**Libraries:** `dotenv` (transitive via `@nestjs/config`)

### phase-02-auth/TD-01

**Recommendation:** Argon2id — For a greenfield project in 2026, Argon2id is the OWASP-recommended choice. The native build dependency is a one-time Docker setup cost. The project has no legacy constraints favoring bcrypt. OWASP minimum: 19MiB memory, 2 iterations.
**Libraries:** `argon2@^0.41.x`

### phase-02-auth/TD-02

**Recommendation:** Option A (@nestjs/passport) — The project plan includes only email/password auth for now, but the plugin architecture costs little and future phases may add social login. Aligns with official NestJS docs, making onboarding and maintenance easier.
**Libraries:** `@nestjs/jwt@^11.0.0`

### phase-02-auth/TD-03

**Recommendation:** Option A (Refresh Token Rotation) — Provides the strongest security model with automatic theft detection. The DB write overhead is acceptable for a video platform (auth refresh is infrequent vs. video operations). PostgreSQL is already in the stack, so no new infrastructure needed. Race conditions can be mitigated with a short grace period for the old token.
**Libraries:** —

### phase-02-auth/TD-04

**Recommendation:** Option B (Random Opaque Tokens in DB) — Revocability is important: when a user requests a new password reset, previous tokens should be invalidated. The DB table is trivial to implement, and the tokens table can also serve future needs (e.g., API keys). Keeps email tokens decoupled from the JWT auth system.
**Libraries:** —

### phase-02-auth/TD-05

**Recommendation:** Option A (@nestjs-modules/mailer) — Best NestJS integration with minimal boilerplate. Supports SMTP (matching the architecture diagram), works with MailHog/Mailpit for local development without external dependencies, and scales to any SMTP provider in production. Template engine support (Handlebars) simplifies email formatting. No vendor lock-in.
**Libraries:** `@nestjs-modules/mailer@^2.x`, `handlebars@^4.x`

### phase-02-auth/TD-06

**Recommendation:** Option A (class-validator + class-transformer) — This is a backend-only project (no shared schemas with frontend), so Zod's single-source-of-truth advantage is less impactful. class-validator is the documented NestJS approach, and the project already uses decorators extensively (TypeORM entities, NestJS DI). Fewer integration surprises with NestJS 11.
**Libraries:** `class-validator@^0.14.x`, `class-transformer@^0.5.x`

### phase-02-auth/TD-07

**Recommendation:** Option A (Custom Domain Exception Filter) — Provides machine-readable error codes that the Next.js frontend can switch on, without the overhead of RFC 9457's URI-based type system. The project is single-consumer (first-party frontend), so a simple `{ statusCode, error, message }` format with domain codes balances clarity and simplicity. The custom filter cost is low — two small files.
**Libraries:** —

### phase-02-auth/TD-08

**Recommendation:** Option A (@nestjs/throttler) — Native NestJS integration is decisive: the guard system allows scoping rate limiting to `AuthModule` only via module-level `APP_GUARD`, with `@SkipThrottle()` for exemptions. The project is single-instance with no distributed requirements, so in-memory storage is sufficient. Using express-rate-limit would bypass NestJS's DI and guard lifecycle for no clear benefit.
**Libraries:** `@nestjs/throttler@^6.x`

### phase-02-auth/TD-09

**Recommendation:** Option B (Opaque) — Since DB lookup is mandatory (TD-03), JWT signature adds no security value. Opaque tokens are shorter, leak no data, and are simpler to generate.
**Libraries:** `@nestjs/jwt@^11.0.0`

### phase-02-auth/TD-10

**Recommendation:** Option A — The platform is a video sharing service with URL-based channel handles. A strict `[a-z0-9_]` allowlist is the simplest and most portable choice: no extra dependencies, no edge cases around hyphen positioning, and the `user_<random>` fallback provides a valid handle even for extreme email prefixes. Hyphens can always be added in a future iteration if user feedback justifies it.
**Libraries:** —

### phase-02-auth-frontend/TD-01

**Recommendation:** Three reasons. (1) **Architectural fit.** The strict-BFF model in `next-frontend-config-base/TD-03` already nominates the Route Handler as the only NestJS caller; cookie-based sessions are the natural match, and Auth.js's framework adds layers between the BFF and the cookie that buy nothing because the backend is the auth authority — Auth.js's value (DB adapters, OAuth providers, magic-link, `getServerSession` helpers) is mostly unused in this configuration. (2) **Smaller blast radius.** A ~50-LOC session helper is grep-friendly, debuggable, and test-friendly via the existing MSW+BFF integration test pattern; a misconfigured Auth.js callback is a longer fault-isolation loop. (3) **Compatibility with Next.js 16 / React 19.** Built-in `next/headers` `cookies()` is the canonical primitive both runtimes already use; Auth.js v5 versions track Next.js majors with a lag, adding compatibility risk that Option A does not have. Option C is rejected as unsafe (`localStorage` for refresh tokens) and architecturally regressive (loses RSC personalization).
**Libraries:** —

### phase-02-auth-frontend/TD-02

**Recommendation:** Three reasons. (1) **Defense in depth on the cookie content** — `httpOnly` blocks JS, encryption blocks accidental log/proxy inspection; the marginal cost is one ~3KB dep. (2) **Single cookie to manage** simplifies logout (one `session.destroy()` call) and avoids the orphan-cookie failure mode of Option A. (3) **Room to carry minimal user metadata** (`userId`, `email`, `channelSlug`) lets `app/layout.tsx` RSC render the authenticated chrome (avatar, channel name) without a per-render `/auth/me` round-trip — Phase 04+ gains compound here. Option A is a viable downgrade if the team rejects `iron-session` for any reason; the migration A→B (or B→A) is a one-Route-Handler refactor with no test changes downstream because the BFF interface is unchanged. Option C is rejected: it solves a problem (server-side revocation) the project does not have at the cost of infrastructure the project does not own.
**Libraries:** iron-session

### phase-02-auth-frontend/TD-03

**Recommendation:** The single-flight detail is non-trivial and goes in the helper from day one — tested by MSW with a "two concurrent intercepted upstream calls; one refresh expected" assertion. Option B's client-driven pattern is rejected because it doesn't replace Option A (RSC still needs server-side refresh) — adopting B means doing both. Option C's pre-emptive timer is rejected because the failure modes (multiple tabs, sleep/wake) outweigh the latency saving and force a `"use client"` shell near the root.
**Libraries:** —

### phase-02-auth-frontend/TD-04

**Recommendation:** Three reasons. (1) **Decoupled from TD-05** — works with Route Handlers OR Server Actions; the form code does not change if TD-05 is revisited later. (2) **Aligned with shadcn's canonical form primitive** — the project already commits to `radix-nova` shadcn (`components.json`); `npx shadcn@latest add form` produces react-hook-form wrappers; choosing react-hook-form means using the supported primitive instead of hand-rolling around it. (3) **Zod-first developer ergonomics match the rest of the FE foundation** — `next-frontend-config-base/TD-01` chose Zod 4 for env; the same schemas-as-source-of-truth pattern carries to forms with zero new validator paradigm. Option B is rejected for impedance with shadcn's primitive and for over-investing in progressive-enhancement that the strict-BFF model does not require. Option C is rejected for the per-field boilerplate and the loss of client-side feedback on a project that values quick, type-safe form iteration.
**Libraries:** react-hook-form, @hookform/resolvers

### phase-02-auth-frontend/TD-05

**Recommendation:** Three reasons. (1) **Strict-BFF alignment.** `next-frontend-config-base/TD-03` named Route Handlers as the BFF surface; Option A keeps every mutation visible under `app/api/**`. (2) **Test scaffold already exists** — MSW+BFF integration test pattern; Option A reuses it with zero invention. (3) **Single mutation surface** — Phase 02 sets the precedent for Phases 03–07; uniformity beats per-mutation idiom-picking when the cost of inconsistency compounds (Option C). Option B has ergonomic appeal for the simplest forms but fragments the BFF surface and forces test-pattern reinvention; if progressive enhancement is later wanted for specific forms, migration is per-form. Option A is the safer default and cheaper baseline.
**Libraries:** —

### phase-02-auth-frontend/TD-06

**Recommendation:** Two reinforcing reasons. (1) **No first-render flicker, no round-trip** — the session is delivered in the same response as the page HTML; the Client Provider hydrates with the correct initial state; users never see "Login" briefly turn into their avatar. (2) **No new BFF endpoint** — the cookie is the source of truth, RSC reads it, the Provider broadcasts it; the BFF surface stays minimal. The `router.refresh()` requirement after mid-session mutations is a small price (one line in the relevant mutation handler) for the structural benefits. Option B is rejected for the double-read-and-flicker; Option C is dominated by Option B and rejected.
**Libraries:** —

### phase-02-auth-frontend/TD-07

**Recommendation:** Three reasons. (1) **First-paint-correct** — the user sees the right outcome on the first paint, no skeleton, no flicker. (2) **Single integration pattern across both flows** — confirmation is RSC-only; reset is RSC + Client form (TD-04, TD-05 patterns reused) — both share the "RSC owns the token, Client Component owns the input" split. (3) **Email-prefetch behavior** is solved at the backend's idempotent-confirmation level (a small note for `/plan-build` to confirm; not a separate TD). Option B's Route-Handler-as-link-target adds redirects for no clean gain. Option C is dominated.
**Libraries:** —

## Inherited Conventions

- Backend config uses namespaced `registerAs` factories, one file per domain in `src/config/`. _(from phase 01)_
- Env variables use a Joi schema in `src/config/env.validation.ts`, passed to `ConfigModule.forRoot` with `allowUnknown: true` and `abortEarly: false`. _(from phase 01)_
- Inject config via `ConfigType<typeof xxxConfig>` and `@Inject(xxxConfig.KEY)`; factories also remain importable for non-DI contexts. _(from phase 01)_
- `data-source.ts` loads `.env` via `import 'dotenv/config'`, then imports and calls `databaseConfig`. _(from phase 01)_
- Source database connection parameters from one `databaseConfig` factory; do not duplicate them between `AppModule` and `data-source.ts`. _(from phase 01)_
- Use `TypeOrmModule.forRootAsync` with `ConfigModule`, `databaseConfig.KEY`, `autoLoadEntities: true`, and `synchronize: false`. _(from phase 01)_
- Backend config uses namespaced `registerAs` factories, one file per domain in `src/config/`. _(from phase 02)_
- Env variables use a Joi schema in `src/config/env.validation.ts`, passed to `ConfigModule.forRoot` with `allowUnknown: true` and `abortEarly: false`. _(from phase 02)_
- Inject config via `ConfigType<typeof xxxConfig>` and `@Inject(xxxConfig.KEY)`; factories also remain importable for non-DI contexts. _(from phase 02)_
- `data-source.ts` loads `.env` via `import 'dotenv/config'`, then imports and calls `databaseConfig`. _(from phase 02)_
- Source database connection parameters from one `databaseConfig` factory; do not duplicate them between `AppModule` and `data-source.ts`. _(from phase 02)_
- Use `TypeOrmModule.forRootAsync` with `ConfigModule`, `databaseConfig.KEY`, `autoLoadEntities: true`, and `synchronize: false`. _(from phase 02)_

## Inherited Deferred Capabilities

| Capability | Status | Origin phase | Rationale |
|-----------|--------|--------------|-----------|
| Telas de frontend | deferred | phase-01-configuracao-base | `next-frontend/` is not initialized in this phase; UI surfaces start in a later phase. |
| Telas de cadastro, login, confirmação de conta e recuperação de senha | deferred | phase-02-auth | `next-frontend/` is not initialized in this phase; UI surfaces start in a later phase. |
| "Confirmação de conta via e-mail com link de ativação" | deferred | phase-02-auth-frontend | deferred_to_next_phase — UI landing screen de-scoped 2026-05-14; FE confirmation flow (TD-07) picked up by a future phase. BE side unchanged in `phase-02-auth`. |
| "Logout" | deferred | phase-02-auth-frontend | deferred_to_next_phase — logout button lives inside authenticated chrome (typically Phase 04). Phase 02 still implements POST `/api/auth/logout` (BFF route handler + `session.destroy()`) so the contract is ready when the chrome lands. |
| "Recuperação de senha (destination screen / set-new-password)" | deferred | phase-02-auth-frontend | deferred_to_next_phase — `/forgot-password` ships this phase sending the e-mail; the reset-password destination screen is absent from Figma → link destination remains a 404 until a later phase delivers the screen via `/screen-inventory` extension run. Documented as a known gap. |
| "Telas de cadastro, login, confirmação de conta e recuperação de senha" | deferred | phase-02-auth-frontend | a tela de confirmação da conta não será implementada nesta fase corrente, será adiada — the umbrella bullet's full coverage requires the confirmação and reset-password destination screens; both are deferred per Non-UI rows above. The 3 ship-this-phase telas (signup, login, forgot-password) are inventoried and covered by their own verbs; the umbrella bullet itself is deferred to the phase that lands the missing screens. |

## Non-UI / Deferred Capabilities

_None._

## Testing Requirements

### nestjs-project

| Artifact type | Required layers |
|---------------|-----------------|
| Entity | Integration: constraints, defaults, and `select: false` |
| Service with branching and database access | Unit: branch logic with mocked repository; Integration: database contract |
| Service with database access only | Integration: database contract |
| Service with configured library | Unit: real library with test configuration |
| Service with side-effect dependency (storage) | Integration: real capture service or local adapter |
| Module with configured imports | Unit: compilation test |
| Controller | E2E only; no unit tests |
| DTO | E2E: one validation wiring test per endpoint |

### Docker infrastructure

| Artifact type | Required layers |
|---------------|-----------------|
| Docker Compose integration (storage, queue, worker) | Integration using real Compose services: upload and read an object from storage; enqueue and consume a processing job; verify worker transitions `draft → processing → ready` on success and `draft → processing → error` after terminal failure. |
