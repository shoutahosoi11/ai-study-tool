// A response can arrive after the response of a save that started later; it is then out of date.
export function createSaveResponseOrder() {
  let startedCount = 0;
  const acceptedNumbers = new Map<string, number>();

  return function startSave(questionId: string) {
    const saveNumber = ++startedCount;
    return function acceptResponse() {
      if (saveNumber < (acceptedNumbers.get(questionId) ?? 0)) {
        return false;
      }
      acceptedNumbers.set(questionId, saveNumber);
      return true;
    };
  };
}
