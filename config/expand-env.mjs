// Runtime-safe APP_CONFIG expansion: no filesystem or Node-only dependencies.
/** @param {string} raw @param {Record<string, string | undefined>} [target] */
export function expandAppConfig(raw, target = process.env) {
  // Vercel stores pasted values literally, unlike a dotenv file parser.
  raw = raw.trim();
  if (/^(?:export\s+)?APP_CONFIG\s*=/.test(raw)) {
    raw = raw.replace(/^(?:export\s+)?APP_CONFIG\s*=\s*/, "");
  }
  if (
    (raw.startsWith("'") && raw.endsWith("'")) ||
    (raw.startsWith("`") && raw.endsWith("`"))
  ) {
    raw = raw.slice(1, -1);
  }
  let values;
  try {
    values = JSON.parse(raw);
    // Also accept a JSON-encoded string containing the configuration object.
    if (typeof values === "string") values = JSON.parse(values);
  } catch {
    throw new Error(
      "APP_CONFIG must contain valid JSON. In Vercel, paste the JSON object as the value of APP_CONFIG (no surrounding quotes or APP_CONFIG= prefix). Check for trailing commas and unescaped quotes. Configuration contents are hidden.",
    );
  }
  if (!values || Array.isArray(values) || typeof values !== "object")
    throw new Error(
      "APP_CONFIG must be an object of environment names and string values",
    );
  for (const [key, value] of Object.entries(values)) {
    if (
      !/^[A-Z][A-Z0-9_]*$/.test(key) ||
      key === "APP_CONFIG" ||
      typeof value !== "string"
    )
      throw new Error("APP_CONFIG requires uppercase keys and string values");
  }
  for (const [key, value] of Object.entries(values)) {
    if (target[key] === undefined) target[key] = value;
  }
}
