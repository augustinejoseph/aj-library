export function allowed(email: string | null | undefined) {
  return (
    !!email &&
    !!process.env.ALLOWED_EMAIL &&
    email.trim().toLowerCase() ===
      process.env.ALLOWED_EMAIL.trim().toLowerCase()
  );
}
export function sameOrigin(req: Request) {
  return req.headers.get("origin") === new URL(req.url).origin;
}
