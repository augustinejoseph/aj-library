import { local } from "./offline";
import { type DefinitionLanguage } from "./definition-languages";

export type Dictionary = Record<string, string>;
export function normalizeWord(word: string) {
  return word
    .normalize("NFC")
    .trim()
    .toLowerCase()
    .replace(/^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, "");
}
export function parseDictionary(value: unknown): Dictionary {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid dictionary format.");
  const entries = Object.entries(value);
  if (!entries.length || entries.length > 200000)
    throw new Error("Dictionary must contain 1 to 200,000 entries.");
  const dictionary: Dictionary = Object.create(null);
  for (const [word, meaning] of entries) {
    const key = normalizeWord(word);
    if (
      !key ||
      key.length > 150 ||
      typeof meaning !== "string" ||
      !meaning.trim() ||
      meaning.length > 20000
    )
      throw new Error(
        "Each entry must have a word and a non-empty definition of at most 20,000 characters.",
      );
    dictionary[key] = meaning.trim();
  }
  return dictionary;
}
const dictionaries = new Map<DefinitionLanguage, Promise<Dictionary>>();
const dictionaryFiles = { English: "en", Malayalam: "ml" } as const;
const dictionaryVersion = "1";

export function loadDictionary(
  language: DefinitionLanguage,
): Promise<Dictionary> {
  const pending = dictionaries.get(language);
  if (pending) return pending;
  const loading = (async () => {
    const db = await local();
    const key = `dictionary:${dictionaryVersion}:${language}`;
    const cached = await db.get("assets", key);
    if (cached) {
      try {
        return parseDictionary(JSON.parse(await cached.text()));
      } catch {
        await db.delete("assets", key);
      }
    }
    const response = await fetch(
      `/dictionaries/${dictionaryFiles[language]}.json`,
    );
    if (!response.ok)
      throw new Error(
        `${language} dictionary unavailable. Connect once to download it for offline reading.`,
      );
    const dictionary = parseDictionary(await response.json());
    // Keep reading available when storage is full; retry persistence next launch.
    try {
      await db.put(
        "assets",
        new Blob([JSON.stringify(dictionary)], { type: "application/json" }),
        key,
      );
    } catch {}
    return dictionary;
  })().catch((error) => {
    dictionaries.delete(language);
    throw error;
  });
  dictionaries.set(language, loading);
  return loading;
}
export async function lookupWord(word: string, language: DefinitionLanguage) {
  const dictionary = await loadDictionary(language);
  const key = normalizeWord(word);
  return Object.hasOwn(dictionary, key) ? dictionary[key] : undefined;
}
