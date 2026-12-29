import { registerAs } from '@nestjs/config';

export default registerAs('videoUpload', () => ({
  maxSizeBytes: Number(process.env.VIDEO_MAX_SIZE_BYTES ?? 10_000_000_000),
}));
