// A note still equal to its previous initial value has not been edited by the user.
export function applyInitialNoteChanges(
  notes: Record<string, string>,
  previousInitialNotes: Record<string, string>,
  nextInitialNotes: Record<string, string>
): Record<string, string> {
  const result = { ...notes };
  for (const [questionId, nextInitialNote] of Object.entries(nextInitialNotes)) {
    if ((notes[questionId] ?? "") === (previousInitialNotes[questionId] ?? "")) {
      result[questionId] = nextInitialNote;
    }
  }
  return result;
}
