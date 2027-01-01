import type { SavedQuestion } from "../types/question";

function normalizeForSearch(text: string): string {
  return text.normalize("NFKC").toLowerCase();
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
