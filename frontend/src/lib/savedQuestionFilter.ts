import type { SavedQuestion } from "../types/question";

function normalizeForSearch(text: string): string {
  // toLowerCase() turns "Σ" into "ς" or "σ" depending on its position.
  return text.normalize("NFKC").toLowerCase().replace(/ς/g, "σ");
}

export function filterSavedQuestions(
  questions: SavedQuestion[],
  searchText: string,
): SavedQuestion[] {
  const searchWords = normalizeForSearch(searchText)
    .split(/\s+/)
    .filter(Boolean);

  return questions.filter(({ content, explanation, note }) => {
    const texts = [content, explanation, note].map(normalizeForSearch);

    return searchWords.every((word) =>
      texts.some((text) => text.includes(word)),
    );
  });
}
