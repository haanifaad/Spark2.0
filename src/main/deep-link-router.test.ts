// @vitest-environment node

import { describe, expect, it } from "vitest";
import { parseDeepLink } from "./deep-link-router";

describe("parseDeepLink (SPARK separation)", () => {
  it("accepts spark:// protocol links for MCP auth, Slack, Discord, and NEAR", () => {
    expect(parseDeepLink("spark://mcp-auth?code=abc&state=xyz")).toEqual({
      kind: "mcp-auth",
      code: "abc",
      state: "xyz",
    });
    expect(parseDeepLink("spark://slack-workspace?nonce=n1&grant=g1")).toEqual({
      kind: "slack-workspace",
      nonce: "n1",
      grant: "g1",
    });
    expect(parseDeepLink("spark://discord-guild?nonce=n2&grant=g2")).toEqual({
      kind: "discord-guild",
      nonce: "n2",
      grant: "g2",
    });
    expect(parseDeepLink("spark://near-signature?nonce=n3&data=d3")).toEqual({
      kind: "near-signature",
      nonce: "n3",
      data: "d3",
    });
  });

  it("does not claim openbot:// links", () => {
    expect(parseDeepLink("openbot://mcp-auth?code=abc&state=xyz")).toBeNull();
    expect(parseDeepLink("openbot://slack-workspace?nonce=n1&grant=g1")).toBeNull();
  });
});
