import { registerAs } from '@nestjs/config';

export default registerAs('storage', () => {
  const internalEndpoint = process.env.MINIO_ENDPOINT_INTERNAL;

  return {
    internalEndpoint,
    publicEndpoint: process.env.MINIO_ENDPOINT_PUBLIC,
    bucket: process.env.MINIO_BUCKET ?? 'streamtube-videos-dev',
    region: process.env.AWS_REGION ?? 'us-east-1',
    accessKeyId: process.env.MINIO_ROOT_USER ?? process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey:
      process.env.MINIO_ROOT_PASSWORD ?? process.env.AWS_SECRET_ACCESS_KEY,
    forcePathStyle:
      process.env.S3_FORCE_PATH_STYLE === undefined
        ? Boolean(internalEndpoint)
        : process.env.S3_FORCE_PATH_STYLE === 'true',
    createBucketOnStartup: Boolean(internalEndpoint),
  };
});
