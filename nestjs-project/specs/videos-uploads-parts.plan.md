---
subproject: backend
runner: jest+supertest
scope: phase-03-videos
si: SI-03.5
target_file: test/videos-uploads-parts.e2e-spec.ts
---

# POST /videos/:videoId/uploads/parts Test Plan

## Application Overview

This owner-only endpoint creates short-lived presigned `UploadPart` URLs. The client sends video bytes directly to the public MinIO endpoint, and uses the returned ETag when completing the multipart upload.

## Test Scenarios

### 1. POST /videos/:videoId/uploads/parts

**Setup:** Reset the test database; bootstrap the Nest application with production validation and authorization. Use a real MinIO instance from Docker Compose and an owner-owned active multipart upload.

#### 1.1. sign-valid-part-numbers

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-08T16:49:29Z

**Steps:**
  1. Request presigned URLs for valid unique part numbers as the video owner.
    - expect: HTTP 200 contains one URL per requested number, each with `part_number` and `expires_in`.

#### 1.2. upload-part-and-expose-etag-to-client

**Covers AC:** #2
**Source:** auto
**Last sync:** 2026-12-08T16:49:29Z

**Steps:**
  1. Use one returned URL to PUT a fixture part to MinIO with the configured browser `Origin` header.
    - expect: MinIO accepts the part and returns an ETag.
    - expect: CORS response headers allow the configured origin and expose `ETag` to the client.

#### 1.3. reject-unauthorized-invalid-and-unavailable-uploads

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-08T16:49:29Z

**Steps:**
  1. Request URLs without valid authentication, as a non-owner, with duplicate/out-of-range part numbers, and for a video without an active draft multipart upload.
    - expect: requests return the corresponding `UNAUTHORIZED`, `VIDEO_NOT_OWNED`, `VALIDATION_ERROR`, or `INVALID_UPLOAD_STATE` response from the API contract.
    - expect: no URL is issued and storage state is unchanged.

#### 1.4. reject-canceled-and-expired-videos

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-08T17:21:21Z

**Steps:**
  1. Request part URLs for videos in `error/UPLOAD_CANCELED` and `error/UPLOAD_EXPIRED`.
    - expect: Both requests return HTTP 409 `INVALID_UPLOAD_STATE` and no signed part URL is issued.
