---
scope_type: phase
related_phases: [3]
status: decided
date: 2026-12-03
scope_description: "Backend storage, resilient large-video upload, background video processing, unique video URLs, and processing lifecycle for Phase 03."
---

# Technical Decisions — Phase 03: Upload e Processamento de Vídeos

_Subprojects in scope:_

- `nestjs-project/` — owns the API, video persistence, upload orchestration, storage access, processing jobs, and the FFmpeg worker.
- Docker infrastructure — runs the API, worker, object storage, queue, and database as services on the Compose network.

---

## TD-01: Object Storage Provider and Environment Parity

**Scope:** Backend

**Capability:** Serviço de armazenamento de arquivos (vídeos e thumbnails)

**Context:** The architecture names S3 or MinIO but does not settle the runtime provider. The NestJS API and worker need a compatible object-storage API. No object-storage SDK or service dependency is installed yet. In Docker, backend services must connect through the Compose service name (for example, `minio:9000`), never `localhost`. Presigned URLs need a browser-reachable public endpoint; their host must match the host used when signing.

**Options:**

### Option A: Amazon S3 in every environment
- Use AWS S3 in development, staging, and production, with isolated buckets/prefixes and one public endpoint.
- **Pros:** Highest production parity; lifecycle, multipart, range requests, IAM, and managed durability are available consistently.
- **Cons:** Local development depends on AWS credentials and network access; incurs cloud usage and makes development less self-contained.

### Option B: MinIO in every environment
- Run MinIO locally and deploy/manage MinIO for staging and production through the S3-compatible API. The API/worker use MinIO's internal Docker endpoint; signed URLs use its externally reachable endpoint.
- **Pros:** Self-hosted control and a consistent provider across environments; local Docker development is self-contained.
- **Cons:** The team owns production availability, capacity, upgrades, backups, and scaling; S3 API compatibility does not imply identical operational behavior or cloud integration.

### Option C: MinIO locally, Amazon S3 in hosted environments
- Use MinIO in Docker for development and S3 for hosted environments through a common S3 API client/configuration. Configure separate internal S3 endpoints for API/worker traffic and public endpoints for URLs signed for clients.
- **Pros:** Self-contained local setup with managed production storage; minimizes application-level provider branching.
- **Cons:** Local testing cannot fully reproduce AWS IAM, lifecycle, and service behavior; requires compatibility checks against the production provider.

**Recommendation:** Option C — it fits the Docker-first development setup while avoiding ownership of production object-storage operations. Use an internal endpoint such as `http://minio:9000` for API/worker operations and a separately configured, publicly reachable endpoint (for example, `http://localhost:<published-port>` in local development) when signing client-facing URLs; the signed host must be reachable by the client and must not be rewritten after signing.

**Bucket and key organization:** Prefer a private bucket per environment, with stable prefixes separating source videos from generated thumbnails (for example, `videos/{videoId}/source` and `videos/{videoId}/thumbnails/{frameId}.jpg`). Keep the database's canonical video ID and object keys; do not persist time-limited signed URLs as identifiers. Public playback/download addresses are generated as signed URLs when needed.

**Decision:** C (MinIO locally, Amazon S3 in hosted environments)

**Note:** Chosen because the project runs entirely in Docker and must work without a cloud account during development; MinIO and S3 share the same API, so the code stays identical across environments.

---

## TD-02: Resumable Upload Protocol for Files up to 10 GB

**Scope:** Backend

**Capability:** Upload de vídeos com suporte a arquivos de até 10GB sem impacto na performance

**Context:** The API must support uploads up to 10 GB without buffering their bodies in the NestJS process and provide a reliable completion signal for processing. The protocol affects how API-issued upload credentials map to the storage provider and how the API validates and completes an upload.

**Options:**

### Option A: S3 multipart upload with presigned part URLs
- NestJS authorizes the upload and issues short-lived URLs for parts; the uploading client sends parts directly to storage and calls NestJS to complete or abort the upload.
- **Pros:** Keeps large bodies out of both application servers; individual parts can be retried and uploaded concurrently; aligns with S3-compatible storage.
- **Cons:** Requires a multipart lifecycle in the API, part tracking, CORS configuration, and cleanup of abandoned uploads; provider-specific behavior must be verified for MinIO.

**Multipart sizing constraint:** S3 allows at most 10,000 parts per upload and each non-final part must be at least 5 MiB (the final part may be smaller). For a 10 GB object, 5 MiB parts require about 1,908 parts with decimal GB (2,048 if the limit means 10 GiB), within the limit. The API must choose a part size such that `ceil(maximum object size / part size) <= 10,000`; increase the part size if the configured maximum grows. Thus, the 10 GB limit is compatible with S3 multipart constraints.

### Option B: tus resumable-upload protocol through a dedicated upload service
- An uploading client uses tus creation, offset, and PATCH requests against a dedicated tus server, which persists resumable state and writes completed data to object storage.
- **Pros:** Standard protocol with explicit resume semantics and extensions; isolates upload traffic from the core API when separately deployed.
- **Cons:** Adds a service and storage adapter to operate; transfer still passes through that service, increasing its bandwidth and capacity requirements.

### Option C: Multipart upload proxied through NestJS
- The client sends chunks to NestJS, which streams them into object storage and tracks upload progress and completion.
- **Pros:** Centralizes authorization and upload policy in the existing API; does not expose storage URLs or configure browser-to-storage CORS.
- **Cons:** The API remains on the 10 GB data path and must absorb the bandwidth and connection load; scaling upload traffic also scales application infrastructure.

**Recommendation:** Option A — it sends file data directly to object storage while retaining NestJS as the authorization and lifecycle control plane, matching the 10 GB performance goal without loading the API process with file bytes.

**Decision:** A (S3 multipart upload with presigned part URLs)

**Note:** Chosen because it keeps the 10 GB file out of the API process: NestJS only authorizes and tracks the upload, while the client sends parts directly to object storage, and failed parts can be retried individually.

---

## TD-03: Background Video Job Queue

**Scope:** Backend

**Capability:** Serviço de processamento em segundo plano (filas)

**Context:** Upload completion must enqueue metadata extraction and thumbnail generation without making the request wait for FFmpeg work. `nestjs-project` already uses NestJS 11 and PostgreSQL, but has no queue library installed; the architecture leaves the queue as TBD.

**Options:**

### Option A: BullMQ with Redis
- Use Nest's BullMQ integration to persist jobs in Redis and run workers separately from the API; BullMQ supports retries, backoff, and recovery of stalled jobs.
- **Pros:** First-class Nest integration, clear producer/worker separation, persisted jobs, and mature retry/concurrency controls.
- **Cons:** Adds Redis and queue dependencies to local and hosted infrastructure; operational monitoring and Redis persistence become necessary.

### Option B: RabbitMQ with a Nest-compatible client
- Publish processing messages to a durable RabbitMQ queue and consume them from a separate worker.
- **Pros:** Broker-level routing and acknowledgements support multiple consumer services and more elaborate message topologies.
- **Cons:** Adds a broker and client integration; routing capabilities exceed the current single video-processing queue and require separate operational expertise.

### Option C: PostgreSQL-backed job runner
- Store jobs in PostgreSQL and have separate workers claim and process them, using a Postgres-native queue library.
- **Pros:** Avoids introducing another datastore and reuses the existing database operations and Docker service.
- **Cons:** Couples queue throughput and failure load to the application database; the Nest integration and worker operations are less established than BullMQ's official Nest path.

**Recommendation:** Option A — NestJS documents BullMQ as its actively developed queue integration, and the video's CPU-heavy work benefits from independently scalable workers; the cost is operating Redis in addition to PostgreSQL.

**Decision:** A (BullMQ with Redis)

**Note:** Chosen because BullMQ is NestJS's documented queue integration, persists jobs in Redis, supports retries with backoff for failed FFmpeg jobs, and lets the worker run separately from the API; the cost is operating Redis alongside PostgreSQL.

---

## TD-04: Video Object Delivery Addresses

**Scope:** Backend

**Capability:** Reprodução via streaming (sem necessidade de download completo); Download do vídeo pelo usuário

**Context:** Backend code and the worker need an internal object endpoint on the Docker network, while returned playback/download links need to be reachable outside Docker. The phase requires streaming and download URLs, but not transcoding or a frontend implementation. A signed URL includes its host in its signature, so replacing the internal hostname with a public hostname after signing is not a valid endpoint strategy.

**Options:**

### Option A: One externally reachable S3 endpoint
- API and worker use the same public hostname for all storage operations and signed links; Docker services reach that hostname through their network configuration.
- **Pros:** One endpoint and signing configuration; few endpoint-specific settings.
- **Cons:** Container traffic may leave and re-enter the Docker host; local hostnames may not resolve from containers; exposes the storage endpoint as the only configured route.

### Option B: Separate internal endpoint and signed public endpoint
- API/worker operations use a Docker service endpoint such as `http://minio:9000`; the storage client configured for presigning uses a public, client-reachable hostname, and emits a URL signed for that hostname.
- **Pros:** Container-to-storage traffic stays on the Docker network; clients receive usable, time-limited links; backend credentials remain server-side.
- **Cons:** Requires distinct endpoint configuration and verification that the public URL host, scheme, and port match the endpoint used to sign it.

### Option C: API-served object proxy
- API responses stream or redirect object access through the backend's public host rather than returning a storage URL signed for the client.
- **Pros:** Gives the backend control of public access checks and hides the storage hostname.
- **Cons:** Adds proxy/redirect behavior and routes access through the API; streaming and range support become API operational concerns.

**Recommendation:** Option B — it keeps API and worker operations on Docker DNS while producing signed URLs for clients from the correct public host; it also avoids routing video bytes through NestJS.

**Decision:** B (Separate internal endpoint and signed public endpoint)

**Note:** Chosen because containers reach MinIO through the Docker service name while clients need a publicly reachable host; a separate presigning endpoint produces valid signed URLs without routing video bytes through the API.

---

## TD-05: Video Worker Runtime Isolation

**Scope:** Backend

**Capability:** Serviço de processamento em segundo plano (filas)

**Context:** FFmpeg work is CPU- and memory-intensive and may take much longer than an HTTP request. The queue decision (TD-03) needs a worker consumer, and Docker is the project's development runtime. The choice determines whether media processing can scale and restart independently of the NestJS API.

**Options:**

### Option A: Worker inside the API process
- Register the queue consumer in the NestJS API application and run it alongside HTTP request handling.
- **Pros:** Simplest deployment and shared NestJS modules/configuration; no additional container to configure.
- **Cons:** FFmpeg resource use competes with requests; a worker crash or deployment restart affects the API; scaling API replicas also scales consumers.

### Option B: Separate worker process in the API container
- Start the same application image with an explicit worker-only command/process mode in a separate container entrypoint or supervisor.
- **Pros:** Separates runtime roles and allows independent process configuration while reusing one image.
- **Cons:** Still shares the container's resource limits and image lifecycle; process supervision and role-specific startup add complexity.

### Option C: Dedicated worker container
- Build/run a `video-worker` Compose service from the backend image (or a worker-specific image), with its own command, resources, and queue consumer; API and worker share the Docker network and storage.
- **Pros:** Independent restarts, resource limits, and horizontal scaling; matches the separate Video Worker container in the architecture.
- **Cons:** Adds a service and deployment configuration; runtime dependencies such as FFmpeg must be present in the worker image.

**Recommendation:** Option C — a dedicated worker container isolates FFmpeg CPU and memory use from API requests and matches the existing container architecture, while allowing both roles to share the NestJS codebase and Docker network.

**Decision:** C (Dedicated worker container)

**Note:** Chosen because a dedicated worker container isolates FFmpeg CPU and memory use from API requests, can restart and scale independently, and matches the Video Worker container in the project's architecture while reusing the same NestJS codebase.

---

## TD-06: Video Metadata and Thumbnail Processing Toolchain

**Scope:** Backend

**Capability:** Transversal — covers: "Processamento automático do vídeo após upload (extração de duração e metadados)", "Geração automática de thumbnail a partir de um frame do vídeo"

**Context:** The worker must extract duration and stream metadata and generate one thumbnail from the uploaded source. The backend package manifest has no media-processing dependency, and the development Dockerfile currently installs no FFmpeg binaries. Processing must handle files up to 10 GB without loading the entire file into Node.js memory.

**Options:**

### Option A: System `ffprobe` and `ffmpeg` binaries in the worker image
- Use `ffprobe` to emit selected container/stream metadata as JSON, then invoke `ffmpeg` to seek to a chosen timestamp and extract one frame to a temporary/object-storage output.
- **Pros:** Uses FFmpeg's maintained command-line tools; streams file input instead of buffering it in Node; supports broad container/codec coverage and has no Node binding ABI dependency.
- **Cons:** Requires pinning/installing binaries in the worker image, controlling subprocess timeouts/resource limits, and parsing/validating command output.

### Option B: Managed video-processing service
- Upload or expose the source object to a hosted media service that returns metadata and generated thumbnails through its API.
- **Pros:** Removes FFmpeg installation and media-process supervision from the worker; can provide managed scaling and operational monitoring.
- **Cons:** Adds an external service, network/data-transfer cost, provider-specific APIs, and vendor dependence; the worker becomes an integration/orchestration layer rather than the processor.

**Recommendation:** Option A — it fits the architecture's dedicated FFmpeg worker, avoids sending very large media through another service, and keeps the requested metadata and thumbnail outputs under project control.

**Decision:** A (System ffprobe and ffmpeg binaries in the worker image)

**Note:** Chosen because ffprobe and ffmpeg run inside the dedicated worker image, read the 10 GB source without loading it into Node.js memory, and avoid sending large media to an external service while keeping metadata and thumbnail extraction under project control.

---

## TD-07: Unique Public Video URL Identifier

**Scope:** Backend

**Capability:** URL única por vídeo, sem conflito com outros vídeos

**Context:** Each video needs a stable identifier that can form a unique public URL. The project already uses a human-readable channel nickname slug, but a video identifier should not depend on title edits or collide with another creator's video. The ID may also be used in object keys and processing jobs.

**Options:**

### Option A: Random UUID as the public video identifier
- Generate a UUID when the draft record is created and use that immutable value in the route and object-key namespace, backed by a database unique constraint.
- **Pros:** Globally unique in practice, generated without coordination, stable across title changes, and difficult to enumerate.
- **Cons:** Longer and less memorable than a short slug; URLs do not carry a human-readable title.

### Option B: Short random token (Nano ID style)
- Generate a shorter URL-safe random identifier and enforce uniqueness with a database constraint and collision retry.
- **Pros:** More compact and readable in links while remaining non-sequential.
- **Cons:** Requires choosing and maintaining an alphabet/length collision budget; additional generation dependency or custom implementation.

### Option C: Database sequence identifier
- Use a monotonically increasing database ID in the public route.
- **Pros:** Compact, simple, and guaranteed unique by the database.
- **Cons:** Exposes upload volume and ordering; IDs are easy to enumerate and guess.

**Recommendation:** Option A — an immutable UUID generated at draft creation gives the API, object keys, and queue a single stable identity without title coupling or coordination across instances.

**Decision:** A (Random UUID as the public video identifier)

**Note:** Chosen because an immutable UUID generated at draft creation gives the API, object keys, and queue one stable identity, is unique without coordination, does not depend on title edits, and is hard to enumerate.

---

## TD-08: Upload Completion, Video Status Lifecycle, and Processing Failure Policy

**Scope:** Backend

**Capability:** Transversal — covers: "Pré-cadastro automático do vídeo como rascunho ao iniciar o upload", "Processamento automático do vídeo após upload (extração de duração e metadados)", "Geração automática de thumbnail a partir de um frame do vídeo"

**Context:** The video record is created as `draft` when upload begins. Processing must start only after the full source object has been committed to storage, then advance to `processing`; the worker marks it `ready` only after metadata and thumbnail output have been persisted. A terminal media/processing failure must leave a visible `error` state. This decision defines the upload-completion signal, how queue retries affect persisted status, and how unfinished multipart uploads and stale drafts are reclaimed. It depends on the queue choice in TD-03.

**Options:**

### Option A: NestJS completion endpoint enqueues the job
- After multipart completion, the upload client calls NestJS; the API verifies the completed object, records the processing request, and enqueues an idempotent job. The state path is `draft → processing → ready` or `draft → processing → error`; transient worker failures receive bounded retries with backoff, then transition to `error` when exhausted.
- Abort incomplete multipart uploads older than 24 hours. Mark drafts with no completion after 7 days of inactivity as expired and abort their associated multipart upload; retention periods are configurable.
- **Pros:** Explicit completion handshake, API can validate ownership and object identity before scheduling, and failures can be associated with the video record.
- **Cons:** Queue outages during completion require durable retry/reconciliation so a completed object is not stranded in `draft`.

### Option B: Object-storage event notification enqueues the job
- Configure storage to publish an object-created/completed event; a consumer resolves the video record and enqueues processing. Keep the same status path and bounded retries, marking terminal failures `error`.
- Abort incomplete multipart uploads after 24 hours and expire drafts with no completion after 7 days of inactivity, aborting any associated multipart upload; retention periods are configurable.
- **Pros:** Processing trigger originates from the storage commit and can also detect objects written outside the API completion path.
- **Cons:** Event delivery may be duplicated or delayed; storage-specific event configuration and idempotency/reconciliation are required.

### Option C: Periodic reconciliation detects completed uploads
- A scheduled backend job checks draft records and storage object state, then enqueues eligible videos. Keep retry state in the queue and mark `error` after the configured retry limit or a non-retryable media error.
- The reconciliation job also aborts incomplete multipart uploads older than 24 hours and expires drafts after 7 days without completion, aborting their associated multipart uploads; retention periods are configurable.
- **Pros:** Recovers from missed completion callbacks or notifications and has a simple recovery model.
- **Cons:** Processing is delayed until the next scan; repeated storage/database scans add load and need careful concurrency control.

**Recommendation:** Option A — the API already owns upload authorization and draft creation, so an explicit completion handshake gives a clear point to verify the stored object and enqueue an idempotent job. Keep the video `processing` during bounded transient retries, set `ready` only after both metadata and thumbnail writes succeed, and set `error` with a safe failure category after retries are exhausted or input is invalid. Use durable enqueue/reconciliation so a queue outage cannot silently strand a completed upload. Abort incomplete multipart uploads after 24 hours and expire drafts after 7 days without completion, with both periods configurable.

**Decision:** A (NestJS completion endpoint enqueues the job)

**Note:** Chosen because the API already owns upload authorization and draft creation, so an explicit completion call lets it verify the stored object before enqueueing an idempotent job; bounded retries end in a visible error state, and reconciliation plus cleanup prevent stranded or abandoned uploads. Incomplete multipart uploads are aborted after 24 hours and drafts without completion expire after 7 days, both configurable.

---

## TD-09: Streaming and Download Delivery Format

**Scope:** Backend

**Capability:** Reprodução via streaming (sem necessidade de download completo); Download do vídeo pelo usuário

**Context:** Viewers must be able to play videos without first downloading the complete file and explicitly download a video. TD-04 retains the decision about internal storage and public signed endpoints. Delivery format affects range support, storage/processing cost, and playback compatibility. A browser can play only container/codec combinations it supports; an original upload is not guaranteed to be playable in every browser.

**Options:**

### Option A: Original object with signed GET URL and byte ranges
- Return a short-lived signed GET URL for the original object. The object store serves `Range` requests with `206 Partial Content`; for downloads, sign the GET with `Content-Disposition: attachment; filename="..."` and an appropriate `Content-Type` so the browser offers a file download.
- **Pros:** Minimal processing and storage overhead; supports seeking and partial transfer when the provider honors byte ranges; video bytes bypass the API.
- **Cons:** Playback depends on browser support for the uploaded container and codecs, so some originals will not play; signed URLs expose temporary object access and download names must be generated safely.

### Option B: API proxy with range support
- Stream the original through an API endpoint, forwarding `Range` and storage range responses including `206 Partial Content` and `Content-Range`. Serve downloads with `Content-Disposition: attachment`.
- **Pros:** Centralizes authorization and access logging; can control response headers and hide storage URLs.
- **Cons:** Video traffic consumes API bandwidth and connections; the API must correctly forward range and conditional headers and handle client disconnects. Original codec/container compatibility limits still apply.

### Option C: HLS with renditions
- Transcode the source into HLS playlists and segmented renditions, then serve the playlist and segments from object storage/CDN. Provide downloads separately, either as the original object or a selected rendition, with `Content-Disposition: attachment` on the download response.
- **Pros:** Adaptive bitrate playback and controlled output formats improve delivery over variable networks and browser/device coverage.
- **Cons:** Adds transcoding time, worker complexity, storage for multiple renditions and segments, and playlist/segment authorization; downloads need a separately defined artifact and behavior.

**Recommendation:** Option A — it meets the streaming and download requirements with the existing object-storage delivery model and avoids adding transcoding scope. Use byte-range-capable GET delivery for playback and set `Content-Disposition: attachment` for downloads. Playback remains limited by each browser's container/codec support; broad compatibility would require a later transcoding/HLS decision.

**Decision:** A (Original object with signed GET URL and byte ranges)

**Note:** Chosen because it meets the streaming and download requirements with byte-range signed GET URLs served directly by object storage, keeps video bytes off the API, and avoids transcoding scope; browser playback depends on the uploaded container and codec.

---

## Decisions Summary

| ID | Scope | Decision | Recommendation | Choice |
|----|-------|----------|---------------|--------|
| TD-01 | Backend | Object storage provider and environment parity | MinIO locally, S3 in hosted environments | C (MinIO locally, Amazon S3 in hosted environments) |
| TD-02 | Backend | Resumable upload protocol for files up to 10 GB | S3 multipart upload with presigned part URLs | A (S3 multipart upload with presigned part URLs) |
| TD-03 | Backend | Background video job queue | BullMQ with Redis | A (BullMQ with Redis) |
| TD-04 | Backend | Video object delivery addresses | Internal Docker endpoint plus signed public endpoint | B (Separate internal endpoint and signed public endpoint) |
| TD-05 | Backend | Video worker runtime isolation | Dedicated worker container | C (Dedicated worker container) |
| TD-06 | Backend | Video metadata and thumbnail toolchain | `ffprobe` + `ffmpeg` binaries in the worker image | A (System ffprobe and ffmpeg binaries in the worker image) |
| TD-07 | Backend | Unique public video URL identifier | Random UUID with database uniqueness constraint | A (Random UUID as the public video identifier) |
| TD-08 | Backend | Upload completion, status lifecycle, and failure policy | Completion endpoint with bounded retry and terminal error state | A (NestJS completion endpoint enqueues the job) |
| TD-09 | Backend | Streaming and download delivery format | Original object via signed GET with byte-range support; download uses `Content-Disposition: attachment` | A (Original object with signed GET URL and byte ranges) |

## References

- [NestJS Queues](https://docs.nestjs.com/techniques/queues) — current Nest integration for BullMQ, Redis persistence, and worker separation.
- [BullMQ retries](https://docs.bullmq.io/guide/retrying-failing-jobs) — attempts and exponential backoff behavior.
- [Amazon S3 multipart uploads](https://docs.aws.amazon.com/AmazonS3/latest/userguide/mpuoverview.html) — multipart lifecycle and large-object constraints.
- [Amazon S3 presigned URLs](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html) — delegated browser access without AWS credentials.
- [Amazon S3 GetObject API](https://docs.aws.amazon.com/AmazonS3/latest/API/API_GetObject.html) — range retrieval and partial-content responses.
- [MinIO S3 API compatibility](https://docs.min.io/aistor/developers/s3-api-compatibility/) — supported operations and documented differences from S3, including multipart lifecycle behavior.
- [tus resumable upload protocol](https://tus.io/protocols/resumable-upload) — upload offset, resume, and termination protocol.
- [FFmpeg documentation](https://ffmpeg.org/ffmpeg-all.html) — ffprobe machine-readable output and ffmpeg frame extraction.
- [NestJS Docker Compose services](https://docs.docker.com/compose/how-tos/networking/) — service-name DNS and container-to-container networking.
