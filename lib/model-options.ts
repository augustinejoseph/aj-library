export type ModelOption = { id: string; name: string };

export const providerName = (id: string) =>
  ({
    anthropic: "Anthropic (Claude)",
    openai: "OpenAI",
    google: "Google (Gemini)",
    "meta-llama": "Meta (Llama)",
    mistralai: "Mistral",
    deepseek: "DeepSeek",
    "x-ai": "xAI (Grok)",
    cohere: "Cohere",
    qwen: "Qwen",
    amazon: "Amazon (Nova)",
  })[id] || id;

export const modelProvider = (model: string) => model.split("/")[0];

export function providerOptions(models: ModelOption[], current: string) {
  return [
    ...new Set([
      ...models.map((m) => modelProvider(m.id)),
      modelProvider(current),
    ]),
  ]
    .filter(Boolean)
    .sort((a, b) => providerName(a).localeCompare(providerName(b)));
}
