import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { Readable } from 'node:stream';

let storageClient: S3Client | undefined;

const getStorageConfig = () => {
  const endpoint = process.env.TIGRIS_ENDPOINT;
  const region = process.env.TIGRIS_REGION || 'auto';
  const bucket = process.env.TIGRIS_BUCKET;
  const accessKeyId = process.env.TIGRIS_ACCESS_KEY_ID;
  const secretAccessKey = process.env.TIGRIS_SECRET_ACCESS_KEY;

  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    throw new Error('Tigris storage configuration is incomplete.');
  }

  return {
    endpoint,
    region,
    bucket,
    credentials: { accessKeyId, secretAccessKey },
  };
};

export const getFileStorageClient = (): S3Client => {
  if (storageClient) return storageClient;

  const config = getStorageConfig();

  storageClient = new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    credentials: config.credentials,
    forcePathStyle: true,
  });

  return storageClient;
};

export const uploadStoredFile = async (input: {
  key: string;
  body: Readable;
  contentType: string;
  contentLength: number;
}) => {
  const config = getStorageConfig();

  await getFileStorageClient().send(new PutObjectCommand({
    Bucket: config.bucket,
    Key: input.key,
    Body: input.body,
    ContentType: input.contentType,
    ContentLength: input.contentLength,
  }));
};

export const getStoredFile = async (key: string) => {
  const config = getStorageConfig();

  return getFileStorageClient().send(new GetObjectCommand({
    Bucket: config.bucket,
    Key: key,
  }));
};

export const deleteStoredFile = async (key: string) => {
  const config = getStorageConfig();

  await getFileStorageClient().send(new DeleteObjectCommand({
    Bucket: config.bucket,
    Key: key,
  }));
};

export const createStoredFileDownloadUrl = async (
  key: string,
  expiresInSeconds = 300,
) => {
  const config = getStorageConfig();

  return getSignedUrl(
    getFileStorageClient(),
    new GetObjectCommand({
      Bucket: config.bucket,
      Key: key,
    }),
    { expiresIn: expiresInSeconds },
  );
};
