import "../config/load-env.mjs";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
let instance: S3Client;
const client = () => {
  const missing = [
    "R2_ACCOUNT_ID",
    "R2_ACCESS_KEY_ID",
    "R2_SECRET_ACCESS_KEY",
    "R2_BUCKET",
  ].filter((key) => !process.env[key]?.trim());
  if (missing.length)
    throw new Error(
      `R2 storage is not configured. Set ${missing.join(", ")} in APP_CONFIG or the server environment, then restart or redeploy the app.`,
    );
  return (instance ??= new S3Client({
    region: "auto",
    requestChecksumCalculation: "WHEN_REQUIRED",
    endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID!,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!,
    },
  }));
};
const bucket = () => process.env.R2_BUCKET!;
export const storage = {
  upload: (key: string, mime: string, size?: number) =>
    getSignedUrl(
      client(),
      new PutObjectCommand({
        Bucket: bucket(),
        Key: key,
        ContentType: mime,
        ...(size ? { ContentLength: size } : {}),
      }),
      { expiresIn: 900 },
    ),
  read: (key: string) =>
    getSignedUrl(
      client(),
      new GetObjectCommand({
        Bucket: bucket(),
        Key: key,
        ResponseCacheControl: "private, no-store",
      }),
      { expiresIn: 900 },
    ),
  head: (key: string) =>
    client().send(new HeadObjectCommand({ Bucket: bucket(), Key: key })),
  remove: (key: string) =>
    client().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key })),
};
