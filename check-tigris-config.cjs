const fs = require("fs");
const dotenv = require("dotenv");

const raw = fs.readFileSync(".env", "utf8");
const env = dotenv.parse(raw);

for (const name of [
  "TIGRIS_ENDPOINT",
  "TIGRIS_REGION",
  "TIGRIS_BUCKET",
  "TIGRIS_ACCESS_KEY_ID",
  "TIGRIS_SECRET_ACCESS_KEY"
]) {
  const lines = raw.split(/\r?\n/).filter(line =>
    line.trim().startsWith(name + "=")
  );

  console.log(name + ":");
  console.log("  Present:", Boolean(env[name]));
  console.log("  Entries in .env:", lines.length);
}

console.log("Access key starts with tid_:",
  env.TIGRIS_ACCESS_KEY_ID?.startsWith("tid_") ?? false);
console.log("Secret starts with tsec_:",
  env.TIGRIS_SECRET_ACCESS_KEY?.startsWith("tsec_") ?? false);
console.log("Region:", env.TIGRIS_REGION || "(missing)");
console.log("Endpoint:", env.TIGRIS_ENDPOINT || "(missing)");
console.log("Bucket:", env.TIGRIS_BUCKET || "(missing)");
