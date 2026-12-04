import { describe, it, expect } from "vitest";
import {
  modelProvider,
  providerName,
  providerOptions,
} from "../lib/model-options";

describe("provider options", () => {
  it("groups live models and preserves a saved provider missing from the catalog", () => {
    expect(
      providerOptions(
        [
          { id: "openai/a", name: "A" },
          { id: "openai/b", name: "B" },
          { id: "anthropic/c", name: "C" },
        ],
        "google/old",
      ),
    ).toEqual(["anthropic", "google", "openai"]);
    expect(modelProvider("anthropic/claude")).toBe("anthropic");
    expect(providerName("anthropic")).toBe("Anthropic (Claude)");
    expect(providerName("new-provider")).toBe("new-provider");
    expect(providerOptions([], "")).toEqual([]);
  });
});
