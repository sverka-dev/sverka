import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { detectCiSetup } from "../internal/ci-setup.js";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "sverka-ci-setup-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("detectCiSetup", () => {
  it("still disables credential persistence for a project with no Node signals", () => {
    const cfg = detectCiSetup(dir);
    expect(cfg.checkoutWith).toEqual({ "persist-credentials": false });
    expect(cfg.setup).toBeUndefined();
  });

  it("detects bun from bun.lock", () => {
    writeFileSync(join(dir, "bun.lock"), "{}");
    writeFileSync(join(dir, "package.json"), "{}");
    const cfg = detectCiSetup(dir);
    expect(cfg?.setup?.[0]).toMatchObject({ uses: "oven-sh/setup-bun@v2" });
    expect(cfg?.setup?.[1]).toMatchObject({
      run: "bun install --frozen-lockfile --ignore-scripts",
    });
  });

  it("packageManager field wins over lockfiles", () => {
    writeFileSync(join(dir, "package-lock.json"), "{}");
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({ packageManager: "pnpm@9.0.0" }),
    );
    const cfg = detectCiSetup(dir);
    expect(cfg?.setup?.[0]).toMatchObject({ uses: "pnpm/action-setup@v4" });
  });

  it("honors the declared bun version", () => {
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({ packageManager: "bun@1.3.13" }),
    );
    const cfg = detectCiSetup(dir);
    expect(cfg?.setup?.[0]).toMatchObject({
      uses: "oven-sh/setup-bun@v2",
      with: { "bun-version": "1.3.13" },
    });
  });

  it("passes an explicit version to pnpm when packageManager is absent", () => {
    writeFileSync(join(dir, "pnpm-lock.yaml"), "lockfileVersion: '9.0'");
    const cfg = detectCiSetup(dir);
    expect(cfg?.setup?.[0]).toMatchObject({
      uses: "pnpm/action-setup@v4",
      with: { version: "latest" },
    });
  });

  it("uses npm ci when package-lock exists, npm install otherwise", () => {
    writeFileSync(join(dir, "package.json"), "{}");
    writeFileSync(join(dir, "package-lock.json"), "{}");
    expect(detectCiSetup(dir)?.setup?.at(-1)).toMatchObject({
      run: "npm ci --ignore-scripts",
    });
  });

  it("emits recursive submodule checkout when .gitmodules exists", () => {
    writeFileSync(join(dir, ".gitmodules"), "[submodule]");
    const cfg = detectCiSetup(dir);
    expect(cfg?.checkoutWith).toEqual({
      submodules: "recursive",
      "persist-credentials": false,
    });
    expect(cfg?.setup).toBeUndefined();
  });
});

describe("nodeVersion semantics", () => {
  function npmProject(enginesNode?: string) {
    writeFileSync(join(dir, "package-lock.json"), "{}");
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify(
        enginesNode === undefined ? {} : { engines: { node: enginesNode } },
      ),
    );
    const cfg = detectCiSetup(dir);
    const node = cfg?.setup?.find((s) =>
      s.uses?.startsWith("actions/setup-node"),
    );
    return node?.with?.["node-version"];
  }

  it("compiles open floor ranges to lts — >=26.4 must not reach setup-node", () => {
    // regression: an aspirational floor above every released line compiled
    // verbatim produced a workflow that can never install
    expect(npmProject(">=26.4")).toBe("lts/*");
    expect(npmProject(">=22.18.0")).toBe("lts/*");
  });

  it("narrows pinned specs to their major", () => {
    expect(npmProject("20.11.0")).toBe("20");
    expect(npmProject("^20.1.0")).toBe("20");
    expect(npmProject("~22")).toBe("22");
    expect(npmProject("18.x")).toBe("18");
  });

  it("recognizes equivalent pin forms — v/= prefixes and uppercase wildcards", () => {
    // regression: valid semver pin forms fell through to lts/*
    expect(npmProject("v20.11.0")).toBe("20");
    expect(npmProject("=20.11.0")).toBe("20");
    expect(npmProject("20.X")).toBe("20");
    expect(npmProject("18.*")).toBe("18");
  });

  it("compound and malformed specs are not pins — run on lts", () => {
    // regression: prefix-matching treated "^18.17.0 || >=20.5.0" as pinned
    // to 18, and malformed 20.x.0 as pinned to 20
    expect(npmProject("^18.17.0 || >=20.5.0")).toBe("lts/*");
    expect(npmProject("^26.4 || ^24")).toBe("lts/*");
    expect(npmProject("18 - 20")).toBe("lts/*");
    expect(npmProject("*")).toBe("lts/*");
    expect(npmProject("20.x.0")).toBe("lts/*");
  });

  it("falls back to lts without engines", () => {
    expect(npmProject()).toBe("lts/*");
  });
});
