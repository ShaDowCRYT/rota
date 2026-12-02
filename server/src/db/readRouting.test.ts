import { describe, expect, it } from "vitest";

import {
  chooseRead,
  runWithReadRouting,
  shouldUsePrimary,
} from "./readRouting.js";

describe("read routing context", () => {
  it("uses the primary database when no request context exists", () => {
    expect(shouldUsePrimary()).toBe(true);
    expect(chooseRead("read", "write")).toBe("write");
  });

  it("uses the read database for normal reads and primary for forced reads", async () => {
    await runWithReadRouting(false, async () => {
      expect(shouldUsePrimary()).toBe(false);
      expect(chooseRead("read", "write")).toBe("read");
    });

    await runWithReadRouting(true, async () => {
      expect(shouldUsePrimary()).toBe(true);
      expect(chooseRead("read", "write")).toBe("write");
    });
  });
});
