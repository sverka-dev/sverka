import { describe, it, expect } from "vitest";
import { detectSignals, detectPackageManagers } from "../detect.js";

describe("detectPackageManagers — ordering", () => {
  it("sorts by lockfile root proximity before name", () => {
    // regression: bro carries a root package-lock.json plus a nested
    // packages/acp/tui/bun.lock — alphabetical order put bun first and
    // resolution emitted bun commands for an npm-rooted repo
    const signals = detectSignals([
      "package.json",
      "package-lock.json",
      "packages/acp/tui/bun.lock",
    ]);
    const pms = detectPackageManagers(signals, null);
    expect(pms.map((p) => p.name)).toEqual(["npm", "bun"]);
  });

  it("keeps alphabetical order among same-depth lockfiles", () => {
    const signals = detectSignals(["bun.lock", "package-lock.json"]);
    const pms = detectPackageManagers(signals, null);
    expect(pms.map((p) => p.name)).toEqual(["bun", "npm"]);
  });
});
