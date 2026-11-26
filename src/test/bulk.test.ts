import { describe, expect, it } from "vitest";
import { MAX_ROWS } from "@/lib/bulk";

describe("bulk limits", () => {
  it("allows fifty bulk rows", () => {
    expect(MAX_ROWS).toBe(50);
  });
});
