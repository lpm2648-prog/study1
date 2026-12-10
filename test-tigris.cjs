const dotenv = require("dotenv");
const { S3Client, ListObjectsV2Command } = require("@aws-sdk/client-s3");

dotenv.config({ override: true });

const client = new S3Client({
  region: process.env.TIGRIS_REGION || "auto",
  endpoint: "https://t3.storage.dev",
  forcePathStyle: false,
  credentials: {
    accessKeyId: process.env.TIGRIS_ACCESS_KEY_ID,
    secretAccessKey: process.env.TIGRIS_SECRET_ACCESS_KEY,
  },
});

(async () => {
  try {
    const result = await client.send(new ListObjectsV2Command({
      Bucket: process.env.TIGRIS_BUCKET,
      MaxKeys: 1,
    }));
    console.log("TIGRIS CONNECTION SUCCESS");
    console.log("Bucket:", process.env.TIGRIS_BUCKET);
    console.log("Objects returned:", result.KeyCount ?? 0);
  } catch (error) {
    console.log("TIGRIS CONNECTION FAILED");
    console.log("Name:", error.name);
    console.log("Code:", error.Code || error.code || "not provided");
    console.log("HTTP:", error.$metadata?.httpStatusCode || "unknown");
    console.log("Message:", error.message);
  } finally {
    client.destroy();
  }
})();
