export const STORAGE_CLIENT = {
  INTERNAL: Symbol('STORAGE_S3_INTERNAL_CLIENT'),
  PUBLIC: Symbol('STORAGE_S3_PUBLIC_CLIENT'),
} as const;

export const VIDEO_PROCESSING_QUEUE = 'video-processing';
