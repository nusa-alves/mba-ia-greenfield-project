---
subproject: backend
runner: jest+supertest
scope: phase-03-videos
si: SI-03.4
target_file: test/channels-videos-uploads.e2e-spec.ts
---

# POST /channels/:channelId/videos/uploads Test Plan

## Application Overview

This endpoint starts an authenticated multipart upload for a channel owner. It creates a `draft` video in PostgreSQL and a matching multipart upload in MinIO before returning the upload identifiers and part sizing.

## Test Scenarios

### 1. POST /channels/:channelId/videos/uploads

**Setup:** Reset the test database; bootstrap the Nest application with the production validation and exception handling configuration. Run PostgreSQL and MinIO from Docker Compose; use real storage operations and test credentials.

#### 1.1. create-draft-and-initialize-multipart

**Covers AC:** #1, #2
**Source:** auto
**Last sync:** 2026-12-08T16:49:29Z

**Steps:**
  1. Send an authenticated upload request as the owner of an existing channel with a valid filename, video content type, and size.
    - expect: HTTP 201 returns a UUID `id`, `status: draft`, `upload_id`, positive `part_size_bytes`, and canonical `object_key`.
    - expect: PostgreSQL contains the `draft` with the channel FK, `title` equal to `original_filename`, and the returned multipart upload ID.
    - expect: MinIO recognizes the multipart upload for the canonical object key.

#### 1.2. reject-invalid-channel-and-oversized-video

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-08T16:49:29Z

**Steps:**
  1. Send the request for a channel not owned by the caller and for a nonexistent channel.
    - expect: requests return the documented ownership/not-found errors and create no video or open multipart upload.
  2. Send a request whose `size_bytes` exceeds the configured 10 GB maximum.
    - expect: HTTP 413 returns `VIDEO_TOO_LARGE` and creates no video or multipart upload.
