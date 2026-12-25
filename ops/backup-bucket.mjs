// Once, on your own computer (never on the server): node ops/backup-bucket.mjs <bucket>
// Asks for the Backblaze master key, sets the bucket's rules and makes a key for the server that can only add files.
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
const name = process.argv[2], API = process.env.B2_API ?? "https://api.backblazeb2.com";
if (!name) { console.error("Usage: node ops/backup-bucket.mjs <bucket>"); process.exit(1); }
let quiet = false;
const rl = createInterface({ input: process.stdin, output: new Writable({ write(c, _, done) { if (!quiet) process.stdout.write(c); done(); } }), terminal: process.stdin.isTTY });
const lines = rl[Symbol.asyncIterator]();
const ask = async (q, hide = false) => { process.stdout.write(q); quiet = hide; const { value } = await lines.next(); if (hide) process.stdout.write("\n"); quiet = false; return (value ?? "").trim(); };
const id = await ask("Master key ID: "), secret = await ask("Master key (stays invisible): ", true);
rl.close();
const read = async (r) => { const j = await r.json(); if (!r.ok) { console.error(`Backblaze says: ${j.message ?? j.code}`); process.exit(1); } return j; };
const me = await read(await fetch(`${API}/b2api/v3/b2_authorize_account`, { headers: { authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}` } }));
const { apiUrl, s3ApiUrl } = me.apiInfo.storageApi, accountId = me.accountId;
const call = async (what, body) => read(await fetch(`${apiUrl}/b2api/v3/${what}`, { method: "POST", headers: { authorization: me.authorizationToken }, body: JSON.stringify({ accountId, ...body }) }));
const bucket = (await call("b2_list_buckets", { bucketName: name })).buckets[0];
if (!bucket) { console.error(`There is no bucket ${name} in this account`); process.exit(1); }
if (bucket.bucketType !== "allPrivate") { console.error("This bucket is public. Make it private first."); process.exit(1); }
const { bucketId } = bucket, rule = (fileNamePrefix, daysFromUploadingToHiding, daysFromHidingToDeleting) => ({ fileNamePrefix, daysFromUploadingToHiding, daysFromHidingToDeleting });
await call("b2_update_bucket", {
  bucketId, fileLockEnabled: true,
  // Nobody can delete a file in its first 14 days, not even with the master key.
  defaultRetention: { mode: "compliance", period: { duration: 14, unit: "days" } },
  // 14 daily and 6 monthly copies. A hidden monthly copy stays 30 days more, so hiding one in secret does not destroy it.
  lifecycleRules: [rule("daily/", 14, 1), rule("monthly/", 184, 30)],
});
const key = await call("b2_create_key", { keyName: `${name}-server`, bucketId, capabilities: ["writeFiles"] });
console.log(`\nDone. Put these lines in ops/backup.env on the server. They are shown once:\n
B2_ENDPOINT=${new URL(s3ApiUrl).host}
B2_BUCKET=${name}
B2_KEY_ID=${key.applicationKeyId}
B2_KEY=${key.applicationKey}`);
