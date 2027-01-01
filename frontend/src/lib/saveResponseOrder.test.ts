import { describe, expect, it } from "vitest";
import { createSaveResponseOrder } from "./saveResponseOrder";

describe("createSaveResponseOrder", () => {
  it("rejects the response of a save started before an already accepted one", () => {
    const startSave = createSaveResponseOrder();
    const acceptFirstResponse = startSave("question");
    const acceptSecondResponse = startSave("question");

    expect([acceptSecondResponse(), acceptFirstResponse()]).toEqual([true, false]);
  });
});
