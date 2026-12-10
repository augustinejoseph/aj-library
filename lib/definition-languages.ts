export const definitionLanguages = ["English", "Malayalam"] as const;
export type DefinitionLanguage = (typeof definitionLanguages)[number];
