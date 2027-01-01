import { describe, expect, it } from "vitest";
import type { SavedQuestion } from "../types/question";
import { filterSavedQuestions } from "./savedQuestionFilter";

function question(id: string, texts: Partial<SavedQuestion>): SavedQuestion {
  return {
    id,
    question_type: "multiple_choice",
    content: "",
    options: [],
    correct_answer: "",
    explanation: "",
    note: "",
    saved_at: "2026-01-01T00:00:00Z",
    ...texts,
  };
}

function filteredIds(questions: SavedQuestion[], searchText: string): string[] {
  return filterSavedQuestions(questions, searchText).map(({ id }) => id);
}

const cellQuestions = [
  question("both", { content: "細胞とは", note: "分裂を復習" }),
  question("one", { content: "細胞の構造" }),
];

// Each group holds spellings that the search must treat as the same.
const spellingGroups = [
  ["a", "A", "ａ", "Ａ"],
  ["b", "B", "ｂ", "Ｂ"],
  ["ガ", "ｶﾞ"],
  ["ア", "ｱ"],
  ["+", "＋"],
  ["(", "（"],
  ["Σ", "σ", "ς"],
];
const spaces = [" ", "　"];

// Fixed seed, so that a failure happens again on the next run.
let seed = 1;
function randomBelow(limit: number): number {
  seed = (seed * 48271) % 2147483647;
  return seed % limit;
}

function pick<T>(items: T[]): T {
  return items[randomBelow(items.length)];
}

// A word is a list of spelling groups. Spelling it twice gives two variants.
function randomWord(): string[][] {
  return Array.from({ length: 1 + randomBelow(2) }, () =>
    pick(spellingGroups),
  );
}

function spell(words: string[][][]): string {
  return words.map((word) => word.map(pick).join("")).join(pick(spaces));
}

describe("filterSavedQuestions", () => {
  it("searches content, explanation and note only", () => {
    const questions = [
      question("content", { content: "光合成とは" }),
      question("other", { options: ["光合成"], correct_answer: "光合成" }),
      question("explanation", { explanation: "光合成の説明" }),
      question("note", { note: "光合成を復習" }),
    ];

    expect(filteredIds(questions, "光合成")).toEqual([
      "content",
      "explanation",
      "note",
    ]);
  });

  it("ignores letter case", () => {
    const questions = [question("react", { content: "React の状態" })];

    expect(filteredIds(questions, "react")).toEqual(["react"]);
  });

  it.each([
    ["ＡＰＩ", "API"],
    ["ｶﾞｲﾄﾞ", "ガイド"],
  ])("ignores width: %s finds %s", (searchText, content) => {
    const questions = [question("match", { content })];

    expect(filteredIds(questions, searchText)).toEqual(["match"]);
  });

  it("requires every word", () => {
    expect(filteredIds(cellQuestions, "細胞 分裂")).toEqual(["both"]);
  });

  it("splits words by full-width spaces", () => {
    expect(filteredIds(cellQuestions, "　細胞　　分裂　")).toEqual(["both"]);
  });

  it.each(["", "　　"])("returns all for blank search %j", (searchText) => {
    expect(filteredIds(cellQuestions, searchText)).toEqual(["both", "one"]);
  });

  it("searches symbols as text", () => {
    const questions = [
      question("cpp", { content: "C++(言語)" }),
      question("c", { content: "C言語" }),
    ];

    expect(filteredIds(questions, "C++(")).toEqual(["cpp"]);
  });

  it("does not match across texts", () => {
    const questions = [
      question("split", { content: "関東", explanation: "京都" }),
    ];

    expect(filteredIds(questions, "東京")).toEqual([]);
  });

  it("keeps the search rules for generated inputs", () => {
    for (let round = 0; round < 10000; round++) {
      const texts = ["x", "y", "z"].map((id) => ({
        id,
        content: [randomWord(), randomWord()],
        explanation: [randomWord()],
        note: [randomWord()],
      }));
      const spellQuestions = () =>
        texts.map(({ id, content, explanation, note }) =>
          question(id, {
            content: spell(content),
            explanation: spell(explanation),
            note: spell(note),
          }),
        );
      const questions = spellQuestions();
      const words = [randomWord(), randomWord()];
      const searchText = spell(words);
      const ids = filteredIds(questions, searchText);
      const input = JSON.stringify({ questions, searchText });

      const reversed = spell([...words].reverse());
      expect(filteredIds(questions, reversed), input).toEqual(ids);
      expect(filteredIds(spellQuestions(), spell(words)), input).toEqual(ids);

      const moreWords = spell([...words, randomWord()]);
      expect(ids, input).toEqual(
        expect.arrayContaining(filteredIds(questions, moreWords)),
      );

      const inOriginalOrder = ["x", "y", "z"].filter((id) => ids.includes(id));
      expect(ids, input).toEqual(inOriginalOrder);
    }
  });
});
