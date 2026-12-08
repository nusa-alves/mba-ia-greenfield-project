---
subproject: backend
runner: jest+supertest
scope: phase-03-videos
si: SI-03.9
target_file: test/videos-get.e2e-spec.ts
---

# GET /videos/:videoId Test Plan

## Application Overview

This authenticated management endpoint returns a video's persisted title, lifecycle state, processing metadata, safe failure category, timestamps, and a short-lived thumbnail URL to the owning channel user.

## Test Scenarios

### 1. GET /videos/:videoId

**Setup:** Reset the test database; bootstrap the Nest application with production authentication and authorization. Seed videos in draft, processing, ready, and error states; use real PostgreSQL and MinIO for thumbnail signing.

#### 1.1. return-owner-video-contract-across-lifecycle-states

**Covers AC:** #1, #3
**Source:** auto
**Last sync:** 2026-12-08T16:49:29Z

**Steps:**
  1. Request each lifecycle state as the owning channel user.
    - expect: Responses include `title`, status, metadata, safe `failure_category`, and timestamps with nullable values represented per contract.
    - expect: `thumbnail_url` is present only when a thumbnail exists and is a short-lived signed URL.

#### 1.2. enforce-video-ownership-and-not-found

**Covers AC:** #2
**Source:** auto
**Last sync:** 2026-12-08T16:49:29Z

**Steps:**
  1. Request a video owned by another user and a UUID that does not exist.
    - expect: The other user's video returns `VIDEO_NOT_OWNED` and the missing ID returns `VIDEO_NOT_FOUND`.
