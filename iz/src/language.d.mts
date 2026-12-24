type Language = "tr" | "en";
export function languageCommand(input: string): Language | undefined;
export function alternativeLanguage(q: string, lang: Language): Language | undefined;
export function languageHints(
  input: string,
  established?: boolean,
): { lang?: Language; sample?: string };
