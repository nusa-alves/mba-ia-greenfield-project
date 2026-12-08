---
subproject: backend
runner: jest+supertest
scope: phase-03-videos
si: SI-03.7
target_file: test/videos-uploads-complete.e2e-spec.ts
---

# POST /videos/:videoId/uploads/complete Test Plan

## Application Overview

This owner-only endpoint finalizes a MinIO multipart object, verifies it, persists completion, and enqueues one `video.process` job for the dedicated worker.

## Test Scenarios

### 1. POST /videos/:videoId/uploads/complete

**Setup:** Reset the test database and BullMQ queue; bootstrap the Nest application. Use PostgreSQL, MinIO, and Redis from Docker Compose and upload fixture parts through real presigned URLs.

#### 1.1. complete-upload-and-enqueue-processing

**Covers AC:** #1, #2
**Source:** auto
**Last sync:** 2026-12-08T16:49:29Z

**Steps:**
  1. Complete the owned upload with the ordered part numbers and ETags returned by MinIO.
    - expect: HTTP 202 returns the video ID and `processing` status after MinIO completes and the API verifies the stored object and size.
    - expect: Redis contains one `video.process` job with the contract payload and deterministic video-derived job ID.

#### 1.2. make-repeated-completion-idempotent

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-08T16:49:29Z

**Steps:**
  1. Repeat completion after the first request succeeded, then simulate a completed upload whose queue job is absent and run reconciliation.
    - expect: The repeated request returns current state and does not add a duplicate processing job.
    - expect: Reconciliation restores the missing job so the completed video can be processed.

#### 1.3. reject-malformed-or-incomplete-part-list

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-08T16:49:29Z

**Steps:**
  1. Submit empty, unordered, duplicate, or invalid ETag part lists.
    - expect: The API returns the documented validation or `INVALID_MULTIPART_PARTS` error and does not mark the video `processing`.

#### 1.4. reject-canceled-and-expired-videos

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-08T17:21:21Z

**Steps:**
  1. Submit a completion request for videos in `error/UPLOAD_CANCELED` and `error/UPLOAD_EXPIRED`.
    - expect: Both requests return HTTP 409 `INVALID_UPLOAD_STATE` and do not complete an object or enqueue a processing job.
