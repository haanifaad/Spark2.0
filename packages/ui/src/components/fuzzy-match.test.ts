// @vitest-environment node

import { describe, expect, it } from "vitest";
import { fuzzyMatchParts, fuzzyScore } from "./fuzzy-match";

describe("fuzzy-match", () => {
  it("ranks prefix and word-boundary matches above mid-word matches", () => {
    const prefix = fuzzyScore("Memory Limit", "mem");
    const boundary = fuzzyScore("Server Memory Limit", "mem");
    const midWord = fuzzyScore("Remember", "mem");

    expect(prefix).not.toBeNull();
    expect(boundary).not.toBeNull();
    expect(midWord).not.toBeNull();
    expect(prefix!).toBeGreaterThan(boundary!);
    expect(boundary!).toBeGreaterThan(midWord!);
  });

  it("supports multi-token queries and ordered subsequence matching", () => {
    expect(fuzzyScore("Agent Memory Inspector", "mem ins")).not.toBeNull();
    expect(fuzzyScore("General Settings", "gset")).not.toBeNull();
    expect(fuzzyScore("General Settings", "zxy")).toBeNull();
  });

  it("builds contiguous highlight parts for fuzzy matches", () => {
    const parts = fuzzyMatchParts("New Agent", "na");
    expect(parts.filter((part) => part.match).map((part) => part.text)).toEqual(["N", "A"]);
  });
});
