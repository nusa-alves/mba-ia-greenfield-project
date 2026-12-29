# StreamTube — Plataforma de Compartilhamento de Vídeos

Projeto da disciplina **Desenvolvimento de Aplicações de IA** do MBA de Engenharia de Software com IA da [Full Cycle](https://fullcycle.com.br).

Este é um projeto greenfield desenvolvido para demonstrar como construir uma aplicação do zero utilizando IA de forma adequada no processo de desenvolvimento.

## Professor

<a href="https://github.com/argentinaluiz">
    <img src="https://avatars.githubusercontent.com/u/4926329?v=4?s=100" width="100px;" alt=""/>
    <br />
    <sub>
        <b>Luiz Carlos</b>
    </sub>
</a>

---

## Quadro Branco

- [Quadro Branco](./whiteboard.png)

---

## 🎨 Design System (Figma)

- [FC Tube.fig](./FC%20Tube.fig) — arquivo-fonte do **design system** do projeto no Figma.
- [FC Tube sem padrão.fig](./FC%20Tube%20sem%20padrao.fig) — arquivo-fonte puro, sem tokens, cores, tipografia e espaçamento.

Contém os fundamentos visuais do StreamTube — tokens (cores, tipografia, espaçamento, raios), componentes e as telas da plataforma. É a referência de design para a implementação do frontend: os componentes em `next-frontend/components/ui` (shadcn) e os tokens em `next-frontend/app/globals.css` derivam deste arquivo. Abra-o no Figma (`Arquivo → Importar`) para consultar especificações e estados visuais.

---

## 📋 Pré-requisitos

- Docker e Docker Compose
- Node.js v25+ (para rodar os testes E2E do Playwright no host)
- npm

## 🏗️ Arquitetura

O projeto é um monorepo baseado em containers Docker. Cada subprojeto sobe sua própria stack via `docker compose`.

- **Frontend** (Next.js 16, App Router + React Server Components) — interface da plataforma. Segue o **modelo BFF**: o navegador nunca chama a API NestJS diretamente; todo tráfego passa por Route Handlers same-origin em `app/api/**`, que fazem proxy server-side para a API.
- **API** (NestJS 11) — regras de negócio, autenticação (JWT + refresh token rotation), e-mails, acesso ao banco e controle dos uploads.
- **Database** (PostgreSQL 17) — usuários, canais, tokens de autenticação e metadados dos vídeos.
- **Email Service** (Mailpit) — captura os e-mails transacionais (confirmação de conta e recuperação de senha) em uma UI local.
- **Video Worker** — extrai metadados com `ffprobe` e gera miniaturas com `ffmpeg`.
- **Object Storage** (MinIO) — armazena vídeos e miniaturas e permite acesso direto por URLs assinadas.
- **Message Queue** (BullMQ/Redis) — a fila `video-processing` recebe tarefas de processamento e reconciliação de uploads.

O diagrama de arquitetura completo (C4) está em `docs/diagrams/software-arch.mermaid`.

## 🚀 Como rodar

Os dois subprojetos têm stacks Docker **separadas**. Suba primeiro o backend, rode as migrations e depois o frontend.

### 1. Backend (NestJS + PostgreSQL + Mailpit + MinIO + Redis + video-worker)

Em um clone novo, copie `nestjs-project/.env.example` para `nestjs-project/.env`. Coloque todo o valor de `MAIL_FROM` entre aspas (`MAIL_FROM="StreamTube <noreply@streamtube.com>"`) e mantenha `DB_HOST=db`.

```bash
cd nestjs-project

# Primeira execução: suba a API e suas dependências antes do worker
docker compose up -d --build nestjs-api
docker compose exec nestjs-api npm install

# Cria o schema do banco (obrigatório — synchronize está desabilitado)
docker compose exec nestjs-api npm run migration:run

# Inicia o worker com as dependências e o banco prontos
docker compose up -d --build nestjs-api minio redis video-worker
docker compose ps

# Sobe o servidor de desenvolvimento em watch mode
docker compose exec -d nestjs-api npm run start:dev
```

> O worker monta `nestjs-project/node_modules` do host em modo somente leitura. A instalação no container da API preenche essa pasta. Se o worker iniciou antes da instalação, execute `docker compose restart video-worker` após as migrations.

Serviços disponíveis:

| Serviço | URL / Porta |
|---------|-------------|
| API NestJS | http://localhost:3000 |
| PostgreSQL | `localhost:5432` (banco e usuário: `streamtube`) |
| Mailpit (UI de e-mails) | http://localhost:8025 |
| MinIO (API S3) | http://localhost:9000 |
| MinIO (console) | http://localhost:9001 |
| Redis | `localhost:6379` |
| video-worker | Sem porta publicada (healthcheck interno em `8080/health`) |
| Swagger (opcional) | http://localhost:3000/api/docs — habilite com `SWAGGER_ENABLED=true` |

Variáveis de vídeo (`nestjs-project/compose.yaml` e `.env`):

| Variável | Uso |
|----------|-----|
| `MINIO_ENDPOINT_INTERNAL` | Acesso da API e do worker a `http://minio:9000` |
| `MINIO_ENDPOINT_PUBLIC` | Endereço usado nas URLs assinadas para o cliente |
| `MINIO_BUCKET` | Bucket de vídeos e miniaturas |
| `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD` | Credenciais do MinIO |
| `MINIO_API_CORS_ALLOW_ORIGIN` | Origens permitidas pelo MinIO |
| `REDIS_HOST`, `REDIS_PORT` | Conexão do BullMQ com `redis:6379` |
| `VIDEO_MAX_SIZE_BYTES` | Limite por vídeo (10.000.000.000 bytes) |
| `VIDEO_RECONCILE_INTERVAL_MS` | Intervalo de reconciliação (15 min) |
| `VIDEO_MULTIPART_TTL_MS` | Prazo para abortar uploads incompletos (24 h) |
| `VIDEO_DRAFT_TTL_MS` | Prazo para expirar rascunhos (7 dias) |

### 2. Frontend (Next.js)

```bash
cd next-frontend

# Garanta que o .env.local existe (veja .env.example)
# API_URL aponta para o backend; SESSION_PASSWORD protege a sessão (iron-session)

docker compose up -d
docker compose exec next-frontend npm install        # apenas na primeira vez
docker compose exec -d next-frontend npm run dev
```

A aplicação ficará disponível em **http://localhost:3001**.

> As stacks são separadas, então o frontend acessa o backend via `host.docker.internal:3000` (configurado em `next-frontend/.env.local` e no `extra_hosts` do compose).

## 🧪 Testes

### Backend (Jest)

```bash
cd nestjs-project
# Cria streamtube_test se necessário
docker compose exec -T db psql -X -v ON_ERROR_STOP=1 -U streamtube -d postgres < test/provision.sql
docker compose exec nestjs-api npm test -- --runInBand           # unitários + integração
docker compose exec nestjs-api npm run test:e2e -- --runInBand   # end-to-end (HTTP via supertest)
docker compose exec nestjs-api npm run test:cov -- --runInBand   # cobertura
```

Sufixos: `*.spec.ts` (unitário), `*.integration-spec.ts` (integração com banco real), `*.e2e-spec.ts` (end-to-end). Testes de integração/e2e rodam com `--runInBand`.

> A integração do worker usa a fixture `test/fixtures/sample.mp4`, o MinIO, a fila `video-processing` e o worker real do Compose. Mantenha o `video-worker` ativo e as migrations aplicadas no banco de desenvolvimento `streamtube`.

### Frontend (Vitest + Playwright)

```bash
cd next-frontend
docker compose exec next-frontend npm test            # unitários + integração (Vitest + MSW)
npx playwright test                                   # end-to-end (no host, com dev server em MSW_ENABLED=true)
```

Sufixos: `*.test.ts(x)` (unitário), `*.integration.test.ts(x)` (Route Handlers com MSW), `*.e2e-spec.ts` (Playwright). MSW intercepta as chamadas à API NestJS — os testes nunca batem no backend real.

## ✅ Funcionalidades implementadas

**Fase 01 — Configuração base** e **Fase 02 — Autenticação** estão concluídas (backend + frontend).

### Autenticação (Fase 02)

Fluxo completo de **cadastro → confirmação por e-mail → login → recuperação de senha**, com canal criado automaticamente para cada usuário (a partir do prefixo do e-mail).

Endpoints da API (`nestjs-project`):

| Método & Rota | Descrição |
|---------------|-----------|
| `POST /auth/register` | Cadastro de usuário (cria usuário + canal) |
| `GET /auth/confirm-email?token=` | Confirmação de conta via link do e-mail |
| `POST /auth/resend-confirmation` | Reenvio do e-mail de confirmação |
| `POST /auth/login` | Login (retorna access + refresh token) |
| `POST /auth/refresh` | Rotação de refresh token (com family + grace period) |
| `POST /auth/logout` | Revoga os refresh tokens da sessão |
| `POST /auth/forgot-password` | Solicita e-mail de recuperação de senha |
| `POST /auth/reset-password` | Redefine a senha via token |
| `GET /auth/me` | Dados do usuário autenticado (protegido por JWT) |

Telas e Route Handlers BFF (`next-frontend`):

- `/(auth)/signup`, `/(auth)/login`, `/(auth)/forgot-password` — formulários com React Hook Form + Zod e validação inline.
- `app/api/auth/{signup,login,logout,forgot-password}` — proxy same-origin para a API.

Segurança: senhas com **Argon2**, **JWT** com `JwtAuthGuard` global (opt-out via `@Public()`), **rotação de refresh token** com detecção de reuso, **rate limiting** (`ThrottlerGuard`) nos endpoints de auth, e sessão no navegador via **iron-session** (cookies HTTP-only).

### Vídeos (Fase 03)

A API controla o upload multipart. O cliente envia cada parte diretamente ao MinIO e guarda o número da parte e o `ETag` para concluir o upload.

| Método | Rota | Descrição | Autenticação |
|--------|------|-----------|--------------|
| `POST` | `/channels/:channelId/videos/uploads` | Cria o rascunho e inicia o upload | JWT do dono do canal |
| `POST` | `/videos/:videoId/uploads/parts` | Gera URLs assinadas para as partes | JWT do dono do vídeo |
| `PUT` | URL assinada da parte (MinIO) | Envia uma parte e retorna o `ETag` | URL assinada |
| `GET` | `/videos/:videoId/uploads/parts` | Lista as partes recebidas | JWT do dono do vídeo |
| `DELETE` | `/videos/:videoId/uploads` | Cancela o upload | JWT do dono do vídeo |
| `POST` | `/videos/:videoId/uploads/complete` | Conclui o upload e enfileira o processamento | JWT do dono do vídeo |
| `GET` | `/videos/:videoId` | Consulta metadados e estado do processamento | JWT do dono do vídeo |
| `GET` | `/videos/:videoId/stream` | Gera URL assinada para reprodução do vídeo pronto | Pública |
| `GET` | `/videos/:videoId/download` | Gera URL assinada para download do vídeo pronto | Pública |

## 🛠️ Estrutura do Projeto

```
green-field-ia-project/
├── docs/
│   ├── project-plan.md                  # Planejamento geral do projeto
│   ├── phases/                          # Planos e implementação por fase
│   │   ├── phase-01-configuracao-base/
│   │   ├── phase-02-auth/               # Auth (backend)
│   │   ├── phase-02-auth-frontend/      # Auth (frontend)
│   │   └── phase-03-videos/             # Vídeos (backend)
│   └── diagrams/
│       └── software-arch.mermaid        # Diagrama de arquitetura (C4)
├── nestjs-project/                      # Backend API (NestJS 11)
│   ├── src/
│   │   ├── auth/                        # Cadastro, login, JWT, refresh, reset de senha
│   │   ├── users/                       # Entidade e serviço de usuários
│   │   ├── channels/                    # Canal 1:1 por usuário (nickname do e-mail)
│   │   ├── videos/                      # Upload, processamento e entrega de vídeos
│   │   ├── mail/                        # Envio de e-mails (templates Handlebars)
│   │   ├── common/                      # Filtros, pipes e exceptions de domínio
│   │   ├── config/                      # Configs namespaced (Joi)
│   │   └── database/                    # data-source, migrations e seeds
│   ├── test/                            # Testes e2e
│   ├── compose.yaml                     # API, PostgreSQL, Mailpit, MinIO, Redis e worker
│   ├── Dockerfile.dev
│   └── Dockerfile.video-worker          # Worker com ffmpeg e ffprobe
├── next-frontend/                       # Frontend (Next.js 16, App Router)
│   ├── app/                             # Rotas, layouts, páginas e Route Handlers BFF
│   ├── components/                      # Componentes de auth, UI (shadcn) e ícones
│   ├── lib/                             # env, api (openapi-fetch), auth/session
│   ├── mocks/                           # MSW (handlers + server)
│   ├── tests/                           # E2E (Playwright)
│   ├── compose.yaml                     # Docker Compose (dev server)
│   └── Dockerfile.dev
├── CLAUDE.md                            # Instruções para IA
├── FC Tube.fig                          # Design system do projeto (Figma)
├── whiteboard.png                       # Quadro branco do projeto
└── README.md
```

## 📚 Fases do Projeto

| Fase | Descrição | Status |
|------|-----------|--------|
| **01** | Configuração Base do Projeto | ✅ Concluída |
| **02** | Cadastro, Login e Gerenciamento de Conta | ✅ Concluída |
| **03** | Upload e Processamento de Vídeos | ✅ Concluída |
| **04** | Gerenciamento de Vídeos e Canal | ⏳ Planejada |
| **05** | Página de Visualização do Vídeo | ⏳ Planejada |
| **06** | Interações Sociais (Likes, Comentários, Inscrições) | ⏳ Planejada |
| **07** | Página Inicial, Busca e Finalização | ⏳ Planejada |

Detalhes completos em `docs/project-plan.md`.

## 📖 Stack Tecnológica

| Camada | Tecnologia |
|--------|------------|
| Frontend | Next.js 16, React 19, TypeScript, Tailwind CSS 4, shadcn/ui, React Hook Form + Zod, iron-session, openapi-fetch |
| Backend | NestJS 11, TypeScript, TypeORM, JWT, Argon2, Mailer (Handlebars) |
| Banco de Dados | PostgreSQL 17 |
| E-mail (dev) | Mailpit |
| Containerização | Docker, Docker Compose |
| Testes | Jest, Supertest (backend); Vitest, MSW, Playwright (frontend) |
| Qualidade | ESLint, Prettier |
</content>
