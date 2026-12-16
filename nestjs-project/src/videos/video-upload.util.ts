import {
  MAX_UPLOAD_PARTS,
  MIN_UPLOAD_PART_SIZE_BYTES,
} from './video-upload.constants';

export function calculateUploadPartSizeBytes(sizeBytes: number): number {
  return Math.max(
    MIN_UPLOAD_PART_SIZE_BYTES,
    Math.ceil(sizeBytes / MAX_UPLOAD_PARTS),
  );
}

export function calculateUploadPartCount(sizeBytes: number): number {
  return Math.ceil(sizeBytes / calculateUploadPartSizeBytes(sizeBytes));
}
