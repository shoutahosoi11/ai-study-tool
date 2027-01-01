import { describe, expect, it } from "vitest";
import { applyInitialNoteChanges } from "./applyInitialNoteChanges";

describe("applyInitialNoteChanges", () => {
  it("updates only the notes the user has not edited", () => {
    const notes = { untouched: "old", edited: "typing" };
    const previousInitialNotes = { untouched: "old", edited: "old" };
    const nextInitialNotes = { untouched: "new", edited: "new" };

    expect(applyInitialNoteChanges(notes, previousInitialNotes, nextInitialNotes)).toEqual({
      untouched: "new",
      edited: "typing",
    });
  });
});
