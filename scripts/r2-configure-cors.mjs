/**
 * Allow the browser to upload straight to the R2 bucket (predesigned PUT).
 *
 * Why this exists
 * ───────────────
 * A document (or logo) larger than ~4 MB cannot be relayed through the app server:
 * the platform rejects any serverless request body over ~4.5 MB at the edge (413)
 * before the route runs. The only channel left for large files is the presigned
 * `PUT` the browser makes directly to the bucket — and that request is cross-origin,
 * so it needs a bucket CORS rule naming the app's origins.
 *
 * Without the rule the browser blocks the PUT ("No 'Access-Control-Allow-Origin'"),
 * so `uploadFileToR2` cannot store the file. A 10–12 MB PDF (e.g. an SPD) then
 * falls back to inline base64 and every later save of the plan fails with 413 —
 * the symptom is "AI naming doesn't work, That change is too large to save".
 *
 * Usage
 * ─────
 *   1. Create an R2 API token with **Admin Read & Write** on the bucket (the
 *      upload/read token the app uses has no bucket-config permission — it answers
 *      `AccessDenied` to GetBucketCors/PutBucketCors).
 *   2. Run:
 *        R2_ACCESS_KEY_ID=… R2_SECRET_ACCESS_KEY=… \
 *        R2_ENDPOINT=… R2_BUCKET=… \
 *        node scripts/r2-configure-cors.mjs
 *      …or add the same rule in Cloudflare → R2 → <bucket> → Settings → CORS Policy.
 *
 * The rule below is exactly what `uploadFileToR2` needs: a `PUT` with the file's
 * `Content-Type`, and a `GET`/`HEAD` for the read-back verification.
 */

import {
  GetBucketCorsCommand,
  PutBucketCorsCommand,
  S3Client,
} from "@aws-sdk/client-s3";

const ALLOWED_ORIGINS = [
  "https://plantel.pro",
  "https://dev.plantel.pro",
  "http://localhost:3000",
];

const bucket = process.env.R2_BUCKET;
const endpoint = process.env.R2_ENDPOINT;
const accessKeyId = process.env.R2_ACCESS_KEY_ID;
const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;

if (!bucket || !endpoint || !accessKeyId || !secretAccessKey) {
  console.error(
    "Set R2_BUCKET, R2_ENDPOINT, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY first.",
  );
  process.exit(1);
}

const s3 = new S3Client({
  region: "auto",
  endpoint,
  credentials: { accessKeyId, secretAccessKey },
});

const corsRules = [
  {
    AllowedOrigins: ALLOWED_ORIGINS,
    AllowedMethods: ["PUT", "GET", "HEAD"],
    AllowedHeaders: ["*"],
    ExposeHeaders: ["ETag"],
    MaxAgeSeconds: 3600,
  },
];

try {
  const current = await s3
    .send(new GetBucketCorsCommand({ Bucket: bucket }))
    .catch((error) => {
      console.log(`No readable CORS policy yet (${error?.name ?? error})`);
      return null;
    });
  console.log("Current CORS:", JSON.stringify(current?.CORSRules ?? null));

  await s3.send(
    new PutBucketCorsCommand({
      Bucket: bucket,
      CORSConfiguration: { CORSRules: corsRules },
    }),
  );
  console.log("✓ Bucket CORS updated for:", ALLOWED_ORIGINS.join(", "));
} catch (error) {
  console.error("Failed to update the bucket CORS policy:", error);
  console.error(
    "The R2 token needs Admin Read & Write on the bucket, or set the rule in the Cloudflare dashboard.",
  );
  process.exit(1);
}
