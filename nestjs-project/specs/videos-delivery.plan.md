---
subproject: backend
runner: jest+supertest
scope: phase-03-videos
si: SI-03.10
target_file: test/videos-delivery.e2e-spec.ts
---

# Video Streaming and Download Test Plan

## Application Overview

These public endpoints return short-lived signed MinIO URLs for ready videos, keeping video bytes outside the API while supporting byte-range playback and attachment downloads.

## Test Scenarios

### 1. GET /videos/:videoId/stream and GET /videos/:videoId/download

**Setup:** Bootstrap the API and use the real MinIO service from Docker Compose. Seed a ready video with a readable source object and existing videos in draft, processing, and error states.

#### 1.1. deliver-ready-video-for-streaming-and-download

**Covers AC:** #1, #2
**Source:** auto
**Last sync:** 2026-12-08T16:49:29Z

**Steps:**
  1. Request stream and download links for the ready video without authentication.
    - expect: Both responses include a short-lived URL and `expires_in`; the stream URL accepts a byte-range request to MinIO.
    - expect: The download URL serves the same object with `Content-Disposition: attachment`.

#### 1.2. reject-existing-nonready-videos-and-missing-id

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-08T16:49:29Z

**Steps:**
  1. Request stream and download links for existing videos in `draft`, `processing`, and `error`, then request a nonexistent UUID.
    - expect: Each existing non-ready video returns HTTP 409 `VIDEO_NOT_READY`.
    - expect: Only the nonexistent UUID returns HTTP 404 `VIDEO_NOT_FOUND`.
