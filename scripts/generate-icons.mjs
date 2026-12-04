import sharp from "sharp";
import { readFileSync, mkdirSync } from "node:fs";
const svg = readFileSync(
  new URL("../public/icon.svg", import.meta.url),
  "utf8",
);
const directory = new URL("../public/icons/", import.meta.url);
mkdirSync(directory, { recursive: true });
for (const [name, size, maskable] of [
  ["icon-192.png", 192, false],
  ["icon-512.png", 512, false],
  ["icon-maskable-512.png", 512, true],
  ["apple-touch-icon.png", 180, true],
]) {
  // Maskable and Apple icons use an opaque square; the book stays inside the safe zone.
  const source = maskable ? svg.replace('rx="12"', 'rx="0"') : svg;
  await sharp(Buffer.from(source))
    .resize(size, size)
    .png()
    .toFile(new URL(name, directory).pathname);
}
