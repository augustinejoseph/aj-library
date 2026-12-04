import "../config/load-env.mjs";
export function aiEnabled() {
  return process.env.AI_ENABLED !== "false";
}
export function requireAI() {
  if (!aiEnabled())
    throw new Error(
      "AI processing is disabled in APP_CONFIG (AI_ENABLED=false)",
    );
}
