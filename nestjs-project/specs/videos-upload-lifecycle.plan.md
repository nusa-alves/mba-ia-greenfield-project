---
subproject: backend
runner: jest+supertest
scope: phase-03-videos
si: SI-03.6
target_file: test/videos-upload-lifecycle.e2e-spec.ts
---

# Upload Parts and Cancellation Test Plan

## Application Overview

These owner-only endpoints list MinIO multipart parts so interrupted uploads can be resumed and cancel an incomplete upload by aborting it in storage and recording `UPLOAD_CANCELED`.

## Test Scenarios

### 1. GET /videos/:videoId/uploads/parts

**Setup:** Reset the test database; bootstrap the Nest application with production authorization. Use real PostgreSQL and MinIO services from Docker Compose.

#### 1.1. list-empty-and-uploaded-parts-in-order

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-08T16:49:29Z

**Steps:**
  1. Query parts for an owned active multipart upload with no parts, then upload fixture parts out of order and query again.
    - expect: The empty upload returns `parts: []`.
    - expect: The second response lists storage-reported part numbers, ETags, and sizes in ascending part-number order.

#### 1.2. return-state-errors-when-upload-cannot-resume

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-08T17:21:21Z

**Steps:**
  1. Query parts for a canceled upload, an expired draft, and a draft whose multipart was aborted after 24 hours with `multipart_upload_id` null.
    - expect: Canceled and expired uploads return `UPLOAD_CANCELED` and `UPLOAD_EXPIRED` respectively.
    - expect: The still-live draft without an active multipart returns `INVALID_UPLOAD_STATE`.

### 2. DELETE /videos/:videoId/uploads

**Setup:** Use an authenticated channel owner and an incomplete multipart upload created in the real MinIO service.

#### 2.1. abort-multipart-and-mark-upload-canceled

**Covers AC:** #2
**Source:** auto
**Last sync:** 2026-12-08T16:49:29Z

**Steps:**
  1. Cancel an owned upload with at least one uploaded part.
    - expect: HTTP 204 is returned and MinIO no longer has the multipart upload.
    - expect: PostgreSQL records status `error` and `failure_category: UPLOAD_CANCELED`.

#### 2.2. cancel-draft-after-multipart-was-already-aborted

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-08T17:21:21Z

**Steps:**
  1. Cancel an owned `draft` whose `multipart_upload_id` is `null` because reconciliation already aborted the multipart after 24 hours.
    - expect: HTTP 204 is returned and PostgreSQL records status `error` with `failure_category: UPLOAD_CANCELED`.
    - expect: The API does not call `AbortMultipartUpload` or make a storage request for the absent multipart upload.
