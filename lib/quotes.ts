import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
const schema = z.object({
  bookId: z.string().uuid(),
  model: z.string(),
  sourceVersion: z.string(),
  promptVersion: z.string().optional(),
  pricing: z.object({
    prompt: z.number().nonnegative(),
    completion: z.number().nonnegative(),
  }),
  estimate: z.object({
    input: z.number().int().nonnegative(),
    output: z.number().int().nonnegative(),
    cost: z.number().nonnegative(),
  }),
  total: z.number().int().positive(),
  expires: z.number(),
});
export type Quote = z.infer<typeof schema>;
const signature = (text: string) =>
  createHmac("sha256", process.env.AUTH_SECRET!)
    .update(text)
    .digest("base64url");
export function signQuote(quote: Quote) {
  const text = Buffer.from(JSON.stringify(quote)).toString("base64url");
  return `${text}.${signature(text)}`;
}
export function readQuote(token: string): Quote {
  const [text, sig] = token.split(".");
  const expected = signature(text || "");
  if (
    !sig ||
    sig.length !== expected.length ||
    !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))
  )
    throw new Error("Invalid estimate confirmation");
  const quote = schema.parse(
    JSON.parse(Buffer.from(text, "base64url").toString()),
  );
  if (quote.expires < Date.now())
    throw new Error("Estimate expired; request a new estimate");
  return quote;
}
