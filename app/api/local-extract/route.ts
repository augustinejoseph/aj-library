import "@/config/load-env.mjs";
import { createHmac, timingSafeEqual } from "node:crypto";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
export const runtime = "nodejs";
export const maxDuration = 300;
export async function POST(request: Request) {
  if (process.env.NODE_ENV !== "development")
    return new Response(null, { status: 404 });
  const body = await request.text(),
    time = request.headers.get("X-AJ-Time") || "0",
    secret = process.env.AUTH_SECRET || "";
  if (body.length > 100000) return new Response(null, { status: 413 });
  const expected = createHmac("sha256", secret)
      .update(`aj-library-extractor:${time}.${body}`)
      .digest("hex"),
    signature = request.headers.get("X-AJ-Signature") || "";
  if (
    secret.length < 32 ||
    Math.abs(Date.now() / 1000 - Number(time)) > 300 ||
    !Number.isFinite(Number(time)) ||
    !/^[a-f0-9]{64}$/.test(signature) ||
    !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
  )
    return new Response(null, { status: 401 });
  const local = join(
    process.cwd(),
    process.platform === "win32"
      ? ".venv/Scripts/python.exe"
      : ".venv/bin/python",
  );
  const python = existsSync(local) ? local : "python3";
  return new Promise<Response>((resolve) => {
    const child = execFile(
      python,
      ["-m", "extractor.cli"],
      { timeout: 280000, maxBuffer: 1024 * 1024, env: process.env },
      (error, stdout, stderr) => {
        if (stderr) console.info(stderr.trim());
        if (error) {
          resolve(
            Response.json(
              {
                error:
                  "Book extraction failed. Install requirements.txt in the local Python environment and retry.",
              },
              { status: 422 },
            ),
          );
          return;
        }
        try {
          const result = JSON.parse(stdout);
          resolve(
            Response.json(result, {
              status: result.error ? result.status || 422 : 200,
            }),
          );
        } catch {
          resolve(
            Response.json(
              { error: "Extraction returned an invalid response" },
              { status: 422 },
            ),
          );
        }
      },
    );
    child.stdin?.end(body);
  });
}
