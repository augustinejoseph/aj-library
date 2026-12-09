import assert from "node:assert/strict";
import postgres from "postgres";
import { createServer } from "node:http";
import { spawn, execFileSync } from "node:child_process";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { once } from "node:events";
import { existsSync, writeFileSync, rmSync } from "node:fs";
const python =
  process.platform === "win32"
    ? ".venv/Scripts/python.exe"
    : ".venv/bin/python";
assert.ok(
  existsSync(python),
  "Create .venv and install requirements.txt before this check",
);
const pdf = execFileSync(python, [
  "-c",
  'import pymupdf,sys; d=pymupdf.open(); [(d.new_page().insert_text((72,72),"A useful idea with arguments and caveats.")) for _ in range(45)]; d.set_metadata({"title":"Local import check","author":"Test author"}); sys.stdout.buffer.write(d.tobytes())',
]);
const databaseUrl = process.env.AJ_LIBRARY_TEST_DB;
assert.ok(
  databaseUrl &&
    new URL(databaseUrl).hostname === "127.0.0.1" &&
    new URL(databaseUrl).port === "55438",
  "Set AJ_LIBRARY_TEST_DB to an isolated migrated database at 127.0.0.1:55438",
);
const sql = postgres(databaseUrl, { max: 1, prepare: false });
const bookId = crypto.randomUUID();
const owner = `local-extraction-${bookId}`;
await sql`insert into users (id,email) values (${owner},${owner})`;
await sql`insert into books (id,owner,hash,title,format,size,key) values (${bookId},${owner},${createHash("sha256").update(pdf).digest("hex")},'Local import','pdf',${pdf.length},'test')`;
const lease = crypto.randomUUID();
await sql`update books set status='queued',"processingLease"=${lease},"processingLeaseUntil"=now()+interval '330 seconds' where id=${bookId}`;
let downloads = 0;
const uploaded = new Map();
const storage = createServer(async (req, res) => {
  if (req.method === "GET") {
    downloads++;
    res.end(pdf);
    return;
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  uploaded.set(req.url, Buffer.concat(chunks));
  res.end();
});
storage.listen(0, "127.0.0.1");
await once(storage, "listening");
const objectOrigin = `http://127.0.0.1:${storage.address().port}`;
const origin = "http://localhost:3105",
  secret = randomBytes(32).toString("hex");
writeFileSync(
  "tsconfig.extraction-check.json",
  JSON.stringify({ extends: "./tsconfig.json" }),
);
let output = "";
const app = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "dev", "--port", "3105"],
  {
    env: {
      ...process.env,
      AUTH_SECRET: secret,
      DATABASE_URL: databaseUrl,
      AUTH_URL: origin,
      NEXT_PUBLIC_APP_URL: origin,
      LIBRARY_CONFIG_FILE: ".env.example",
      LIBRARY_TEST_DIST_DIR: ".next/extraction-check",
    },
    stdio: ["ignore", "pipe", "pipe"],
  },
);
app.stdout.on("data", (data) => {
  output = (output + data).slice(-4000);
});
app.stderr.on("data", (data) => {
  output = (output + data).slice(-4000);
});
async function call(payload) {
  const body = JSON.stringify(payload),
    time = String(Math.floor(Date.now() / 1000));
  const r = await fetch(`${origin}/api/extract`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-AJ-Time": time,
      "X-AJ-Signature": createHmac("sha256", secret)
        .update(`aj-library-extractor:${time}.${body}`)
        .digest("hex"),
    },
    body,
  });
  const data = await r.json();
  assert.equal(r.status, 200, JSON.stringify(data));
  return data;
}
try {
  const deadline = Date.now() + 60000;
  let ready = false;
  while (Date.now() < deadline) {
    if (app.exitCode !== null) throw new Error(output);
    try {
      if ((await fetch(origin)).ok) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.ok(ready, output);
  const unsigned = await fetch(`${origin}/api/extract`, {
    method: "POST",
    body: "{}",
  });
  assert.equal(unsigned.status, 401);
  const result = await call({
    action: "process",
    download: `${objectOrigin}/book`,
    format: "pdf",
    hash: createHash("sha256").update(pdf).digest("hex"),
    coverUpload: `${objectOrigin}/cover`,
    start: 0,
    inspect: true,
    bookId,
    lease,
  });
  assert.equal(result.complete, true);
  assert.equal(result.extractedPages, 45);
  assert.equal(downloads, 1);
  const [metadata] =
    await sql`select title,"pageCount" from books where id=${bookId}`;
  assert.equal(metadata.title, "Local import check");
  assert.equal(metadata.pageCount, 45);
  assert.ok(uploaded.get("/cover").length > 0);
  const paragraphs =
    await sql`select text from source_paragraphs where "bookId"=${bookId}`;
  assert.ok(paragraphs.some((p) => p.text.includes("useful idea")));
  assert.equal(uploaded.has("/source"), false);
  console.log(
    "Same-origin 45-page import, single-download reuse, and unsigned-request rejection passed.",
  );
} finally {
  if (app.exitCode === null) {
    const exited = once(app, "exit");
    app.kill("SIGTERM");
    await exited;
  }
  await new Promise((resolve) => storage.close(resolve));
  rmSync("tsconfig.extraction-check.json", { force: true });
  await sql`delete from books where id=${bookId}`;
  await sql`delete from users where id=${owner}`;
  await sql.end();
}
