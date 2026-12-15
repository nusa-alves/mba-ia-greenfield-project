---
libs:
  "@aws-sdk/client-s3":
    version: "3.1185.0"
    context7_id: "/aws/aws-sdk-js-v3"
    fetched_at: "2026-12-04T22:30:06Z"
  "@aws-sdk/s3-request-presigner":
    version: "3.1185.0"
    context7_id: "/aws/aws-sdk-js-v3"
    fetched_at: "2026-12-04T22:30:06Z"
  "@nestjs/bullmq":
    version: "11.0.5"
    context7_id: "/nestjs/bull"
    fetched_at: "2026-12-04T22:30:06Z"
  "bullmq":
    version: "6.7.12"
    context7_id: "/taskforcesh/bullmq"
    fetched_at: "2026-12-04T22:30:06Z"
sources_mtime:
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-04T21:51:40.5116366Z"
  nestjs-project/package.json: "2026-11-30T21:06:19.8252020Z"
  nestjs-project/package-lock.json: "2026-11-30T21:06:19.8252020Z"
  nestjs-project/compose.yaml: "2026-11-30T21:06:19.8124593Z"
  nestjs-project/Dockerfile.dev: "2026-11-30T21:06:19.8124593Z"
---

# Library References — phase-03-videos

### @aws-sdk/client-s3

- **Pinned version:** `3.1185.0` from `npm view @aws-sdk/client-s3 version`. AWS SDK v3 is framework-independent and its package metadata requires Node.js `>=20.0.0`; the current development image uses Node `25.6.0`, and this SDK version is compatible with the NestJS 11 application runtime.
- Use the S3 client commands for multipart lifecycle operations: create the upload, list parts when reconciling, complete it with ordered part numbers and ETags, and abort it when abandoned. The presigned part request must expose ETags through storage CORS so the API can complete the multipart upload.
- Follow the S3 multipart limits from TD-02: at most 10,000 parts, with each non-final part at least 5 MiB. At 5 MiB, a 10 GB file needs about 1,908 parts (decimal GB) or 2,048 parts (10 GiB); choose `partSize` so `ceil(maximumObjectSize / partSize) <= 10,000`.
- Use a private bucket per environment and keep source and generated thumbnails under stable object keys such as `videos/{videoId}/source` and `videos/{videoId}/thumbnails/{frameId}.jpg`. Store canonical IDs/object keys in the database, never time-limited URLs.
- Configure an internal client endpoint using the Compose service DNS name, such as `http://minio:9000`. For client-facing presigned URLs, use a separate S3 client configured with the publicly reachable endpoint before signing; the signed hostname cannot be rewritten afterward. Use path-style addressing for the local MinIO endpoint where required by the service configuration.
- Context7 served current AWS SDK v3 documentation (it had no indexed snapshot for `3.1185.0`): custom S3 endpoints, path-style configuration, multipart ETags, and client-plus-command presigning. The package docs show `GetObject` presigning; the same presigner package is used for `UploadPart` commands.
- Source: [AWS SDK for JavaScript v3](https://github.com/aws/aws-sdk-js-v3)

### @aws-sdk/s3-request-presigner

- **Pinned version:** `3.1185.0` from `npm view @aws-sdk/s3-request-presigner version`, matching `@aws-sdk/client-s3` so the two SDK v3 packages stay on one release. Npm metadata requires Node.js `>=20.0.0`.
- Generate presigned `UploadPart` URLs for multipart uploads and presigned `GetObject` URLs for playback/download. Set the download response's `Content-Disposition: attachment` on the signed `GetObject` request. Sign with the public endpoint client for browser access; API and worker object operations continue to use the internal endpoint client.
- Context7's current v3 documentation shows client-and-command presigning and `expiresIn`; the indexed docs did not include the exact `3.1185.0` snapshot.
- Source: [AWS SDK v3 presigner package](https://github.com/aws/aws-sdk-js-v3/tree/main/packages/s3-request-presigner)

### @nestjs/bullmq

- **Pinned version:** `11.0.5` from `npm view @nestjs/bullmq@11 version`. Npm peer metadata permits `@nestjs/common` and `@nestjs/core` `^10.0.0 || ^11.0.0`, and BullMQ `^3.0.0 || ^4.0.0 || ^5.0.0 || ^6.0.0`; this fits the project's NestJS 11 and BullMQ 6 pins.
- Register the shared Redis connection with `BullModule.forRoot(...)` and the processing queue with `BullModule.registerQueue(...)`. Use the Compose service name (for example, `redis`) for the connection host. The API produces jobs; the dedicated worker application hosts the queue consumer.
- Context7 resolved the Nest integration documentation and returned the NestJS 11 package snapshot/tag `@nestjs/bull@11.0.5`, including installation of the separate `@nestjs/bullmq` and `bullmq` packages.
- Source: [NestJS Bull integration](https://github.com/nestjs/bull)

### bullmq

- **Pinned version:** `6.7.12` from `npm view bullmq version`; it satisfies `@nestjs/bullmq@11.0.5`'s `^6.0.0` peer range.
- The worker consumes jobs from the Redis-backed queue. Configure bounded `attempts` and exponential `backoff` for retryable FFmpeg processing failures; the worker persists `processing`, `ready`, and terminal `error` status through the video service.
- **TD-08 periodic reconciliation and cleanup:** use BullMQ v6 Job Schedulers with a stable scheduler ID and `Queue.upsertJobScheduler(...)` to enqueue recurring reconciliation/cleanup jobs. The existing Redis queue persists scheduling state and the dedicated worker consumes the resulting jobs, so this avoids introducing a second scheduler dependency such as `@nestjs/schedule`.
- Run the periodic cleanup through explicit storage API calls. MinIO documents that `AbortIncompleteMultipartUpload` is not supported as a `PutBucketLifecycle` action; do not rely on an S3 lifecycle rule for MinIO. Reconciliation should abort multipart uploads after 24 hours and expire drafts without completion after 7 days, using the TD-08 configurable retention values.
- Context7's current BullMQ docs show `upsertJobScheduler` as an idempotent upsert for recurring jobs, scheduler templates with attempts/backoff, and Worker consumption. The docs are current; BullMQ 6.7.12 was confirmed separately via npm.
- Sources: [BullMQ Job Schedulers](https://docs.bullmq.io/guide/job-schedulers), [BullMQ retries](https://docs.bullmq.io/guide/retrying-failing-jobs)

### ioredis

- **Pinned version:** `5.11.1`, fixed in `nestjs-project/package.json` and `package-lock.json`. It satisfies BullMQ `6.7.12`'s optional `ioredis` peer dependency (`>=5.0.0`) while staying on the v5 release line.
- BullMQ accepts Redis connection options such as `host` and `port`, but the runtime failed to load its Redis client when `ioredis` was absent. Install this peer explicitly so the NestJS BullMQ integration can open its Redis connection; this was confirmed by the SI-03.3 integration test.
- Sources: [BullMQ 6.7.12 package metadata](https://github.com/taskforcesh/bullmq/blob/v6.7.12/package.json), [ioredis 5.11.1 release](https://github.com/redis/ioredis/releases/tag/v5.11.1), [BullMQ connections](https://docs.bullmq.io/guide/connections)

### FFmpeg and ffprobe system binaries

- These are system command-line programs, not npm dependencies. Install the FFmpeg package in the dedicated `video-worker` image; it provides `ffmpeg` and `ffprobe`. Do not add a Node wrapper package for TD-06.
- Use `ffprobe` to extract machine-readable source metadata and `ffmpeg` to seek/extract a thumbnail frame. Pin the worker base image and OS package revision/digest when the worker image is built; `nestjs-project/Dockerfile.dev` currently does not install FFmpeg.
- Source: [FFmpeg documentation](https://ffmpeg.org/ffmpeg-all.html)

### MinIO Docker image

- **Verified local image:** `dappros/minio:RELEASE.2025-09-07T16-13-09Z`, a third-party copy of the last officially published version. The official image `quay.io/minio/minio:RELEASE.2025-09-07T16-13-09Z` could not be downloaded on 2026-12-08 (`401 Unauthorized`), consistent with MinIO no longer publishing Community Edition images.
- **Verification on 2026-12-08:** `docker run --rm dappros/minio:RELEASE.2025-09-07T16-13-09Z --version` returned `minio version RELEASE.2025-09-07T16-13-09Z`. Its nine `RootFS.Layers` are identical to those of the independent copy `scnd/minio-mirror:RELEASE.2025-09-07T16-13-09Z`.
- This is a third-party copy, without the official image identifier for comparison. It is suitable for local development with test credentials; production use requires building the image from source.
- Keep the MinIO service on the Compose network as `minio:9000`. The API and worker use this internal address; clients receive signed URLs created for the separate public endpoint.
- Context7 MinIO docs confirm S3 multipart API operations and the lifecycle limitation described above. The current upstream distribution state is documented in the [MinIO repository](https://github.com/minio/minio), and the last known image release is [RELEASE.2025-09-07T16-13-09Z](https://github.com/minio/minio/releases/tag/RELEASE.2025-09-07T16-13-09Z).
- **CORS verification (Context7, official MinIO docs):** `BucketCORS`/`PutBucketCors` is not supported or required; CORS is enabled by default for all buckets and HTTP verbs. Configure allowed origins globally with the `MINIO_API_CORS_ALLOW_ORIGIN` environment variable in the Compose service. MinIO exposes `ETag` in CORS responses by default; SI-03.5 verifies that the response header reaches the client. Sources: [MinIO S3 API compatibility](https://github.com/minio/docs/blob/main/source/reference/s3-api-compatibility.rst), [MinIO configuration reference](https://github.com/minio/minio/blob/master/docs/config/README.md), [MinIO CORS response headers](https://github.com/minio/minio/issues/5748).

### Redis Docker image

- **Verified image tag:** `redis:8.12.1-alpine`. The more specific `redis:8.12.1-alpine3.23` tag failed on this computer on 2026-12-08 with `no matching manifest for linux/amd64/v3`. The `redis:8.12.1-alpine` image downloaded successfully with digest `sha256:87c61606a75b9881ae72965b6c1e3a6d676294877cad108035812c34b06b7434`; `redis-server --version` reported `v=8.12.1`.
- Redis is the BullMQ backing service. API and worker containers connect through the Compose service name `redis`, not `localhost`.
- Source: [Redis Official Image tags](https://hub.docker.com/_/redis/tags)

### Other TD implementation components

- **TD-04 and TD-09:** the S3 client and presigner above cover internal/public endpoints, byte-range `GetObject` playback, and attachment downloads; no extra npm package is required for `Content-Disposition` or HTTP range semantics.
- **TD-05:** the API and `video-worker` are separate Compose services. The worker uses the backend image with the system FFmpeg binaries installed.
- **TD-07:** Node's built-in `node:crypto` UUID generator and the database unique constraint need no new npm package.
