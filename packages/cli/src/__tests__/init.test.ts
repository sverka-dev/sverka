import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { main } from "../index.js";
import { vi } from "vitest";

// install tests observe spawnSync; everything else passes through
vi.mock("node:child_process", async (importActual) => {
  const actual = await importActual<typeof import("node:child_process")>();
  return {
    ...actual,
    // stubbed by default: unit tests must never execute a real pm install
    // (slow, network-dependent, and not what is being verified)
    spawnSync: vi.fn(() => ({ status: 0, stderr: "" })),
  };
});
import {
  makeTempDir,
  cleanupTempDir,
  CaptureWriter,
  initGitRepo,
} from "./helpers/fixtures.js";

describe("init command", () => {
  let dir: string;

  beforeEach(async () => {
    vi.clearAllMocks();
    dir = await makeTempDir();
  });

  afterEach(async () => {
    await cleanupTempDir(dir);
  });

  it("creates a sverka.config.ts with default minimal content", async () => {
    const out = new CaptureWriter();
    const code = await main(["init", "--root", dir], { output: out });
    expect(code).toBe(0);
    const configPath = join(dir, "sverka.config.ts");
    expect(existsSync(configPath)).toBe(true);
    const content = await readFile(configPath, "utf8");
    expect(content).toContain("Project");
    expect(content).toContain("Pipeline");
    expect(content).toContain('"verify"');
  });

  it("scaffolds .sverka/ into .gitignore — creates the file when missing", async () => {
    // regression: consumer lint gates picked up generated report artifacts
    // under .sverka/ (nx-devkit biome produced 16 errors on report.html)
    const out = new CaptureWriter();
    await main(["init", "--root", dir], { output: out });
    const gitignore = await readFile(join(dir, ".gitignore"), "utf8");
    expect(gitignore).toContain(".sverka/");
  });

  it("appends .sverka/ to an existing .gitignore without duplicating", async () => {
    await writeFile(join(dir, ".gitignore"), "node_modules/\n");
    const out = new CaptureWriter();
    await main(["init", "--root", dir], { output: out });
    const first = await readFile(join(dir, ".gitignore"), "utf8");
    expect(first).toContain("node_modules/");
    expect(first).toContain(".sverka/");
    // a second init must not duplicate the entry — and --force must not
    // drop the consumer's existing ignore rules either
    await main(["init", "--root", dir, "--force"], { output: out });
    const second = await readFile(join(dir, ".gitignore"), "utf8");
    expect(second.split(".sverka/").length - 1).toBe(1);
    expect(second).toContain("node_modules/");
  });

  it("does not write through a .gitignore symlink — warns and skips", async () => {
    // security regression: a hostile or odd repo could carry .gitignore as a
    // symlink to a writable path outside the project; init must not follow it
    const { symlink } = await import("node:fs/promises");
    const outside = join(dir, "outside-target");
    await writeFile(outside, "do-not-touch\n");
    await symlink(outside, join(dir, ".gitignore"));
    const out = new CaptureWriter();
    await main(["init", "--root", dir], { output: out });
    const content = await readFile(outside, "utf8");
    expect(content).toBe("do-not-touch\n");
    expect(out.stderr.join("\n")).toMatch(/symlink/);
  });

  it("read-only .gitignore warns and skips instead of failing init", async () => {
    // regression: scaffolding is auxiliary — a consumer-managed read-only
    // ignore file must not fail the whole init
    const { chmod } = await import("node:fs/promises");
    const gi = join(dir, ".gitignore");
    await writeFile(gi, "node_modules/\n");
    await chmod(gi, 0o444);
    const out = new CaptureWriter();
    const code = await main(["init", "--root", dir], { output: out });
    expect(code).toBe(0);
    expect(out.stderr.join("\n")).toMatch(/not writable/);
    await chmod(gi, 0o644);
  });

  it("runs the package-manager install when the project has install state — the dep must resolve", async () => {
    // regression (#471): init wrote @sverka/workflow into package.json but
    // never installed it — the consumer's own typecheck then failed on the
    // generated config with TS2307. A lockfile means the project installs
    // through the pm; the new dep must land in node_modules right away.
    const { spawnSync } = await import("node:child_process");
    await writeFile(join(dir, "package-lock.json"), "{}");
    const out = new CaptureWriter();
    await main(["init", "--root", dir], { output: out });
    const calls = (spawnSync as unknown as { mock: { calls: unknown[][] } })
      .mock.calls;
    expect(
      calls.some(
        (c) =>
          // resolved to an absolute path off PATH — bare-name lookup on
          // Windows would search the current directory first
          typeof c[0] === "string" &&
          (c[0] as string).endsWith("npm") &&
          Array.isArray(c[1]) &&
          (c[1] as string[]).includes("install") &&
          // lifecycle hooks of an unchecked-out repo are arbitrary code —
          // the implicit install must never execute them
          (c[1] as string[]).includes("--ignore-scripts"),
      ),
    ).toBe(true);
  });

  it("skips the install when the project was never installed — no lockfile, no node_modules", async () => {
    // a bare directory has no install state: the consumer's own install run
    // will pick the dep up; spawning one here would only surprise
    const { spawnSync } = await import("node:child_process");
    const out = new CaptureWriter();
    await main(["init", "--root", dir], { output: out });
    const calls = (spawnSync as unknown as { mock: { calls: unknown[][] } })
      .mock.calls;
    expect(
      calls.some(
        (c) => Array.isArray(c[1]) && (c[1] as string[]).includes("install"),
      ),
    ).toBe(false);
  });

  it("install failure warns with the manual command instead of failing init", async () => {
    const { spawnSync } = await import("node:child_process");
    await writeFile(join(dir, "package-lock.json"), "{}");
    (
      spawnSync as unknown as {
        mockImplementationOnce: (f: unknown) => void;
      }
    ).mockImplementationOnce(() => ({ status: 1, stderr: "network down" }));
    const out = new CaptureWriter();
    const code = await main(["init", "--root", dir], { output: out });
    expect(code).toBe(0);
    expect(out.stderr.join("\n")).toContain("`npm install` failed");
  });

  it("warns and skips when the package manager is absent from PATH", async () => {
    // regression: a missing pm must degrade to the manual instruction,
    // never crash init or spawn nothing silently
    const realPath = process.env.PATH;
    process.env.PATH = "";
    try {
      await writeFile(join(dir, "package-lock.json"), "{}");
      const out = new CaptureWriter();
      const code = await main(["init", "--root", dir], { output: out });
      expect(code).toBe(0);
      expect(out.stderr.join("\n")).toContain("not found on PATH");
    } finally {
      process.env.PATH = realPath;
    }
  });

  it("init validates the generated config end-to-end — the user sees what will run", async () => {
    // validation loop (#471 follow-up): a config that cannot load is
    // broken onboarding, and silent. init must close the loop — load the
    // config it just wrote and report the steps, so the user immediately
    // sees both that it works and what will execute
    const out = new CaptureWriter();
    const code = await main(["init", "--root", dir], { output: out });
    expect(code).toBe(0);
    const text = out.stderr.join("\n") + out.stdoutText;
    expect(text).toContain("validation:");
    expect(text).toMatch(/validation: .*steps/);
  });

  it("init validation failure warns but does not fail — the config may simply lack its deps", async () => {
    // tolerant by design: when the install was skipped (bare project) or
    // failed, the config cannot load — that is expected state, already
    // warned about. init stays green; the warning names the cause
    const out = new CaptureWriter();
    const code = await main(["init", "--root", dir], { output: out });
    expect(code).toBe(0);
    // bare dir: no install state, no node_modules — load must fail on the
    // missing @sverka/workflow and degrade to the warning path
    expect(out.stderr.join("\n") + out.stdoutText).toMatch(
      /validation: (config loads|could not load)/,
    );
  });

  it("generated config carries a no-new lint disable — the DSL trips it in consumers", async () => {
    // regression: oxlint/eslint no-new flags constructor-registration DSL
    // statements, failing consumer lint gates on a freshly generated config
    const out = new CaptureWriter();
    await main(["init", "--root", dir], { output: out });
    const content = await readFile(join(dir, "sverka.config.ts"), "utf8");
    expect(content).toContain("eslint-disable no-new");
  });

  it("every template carries the no-new header — full and detect included", async () => {
    // the disable is only useful when it is present in whichever template
    // the consumer generates; a single-template check would let the others
    // regress silently
    const out = new CaptureWriter();
    await writeFile(
      join(dir, "package.json"),
      JSON.stringify({ name: "x", scripts: { lint: "eslint ." } }),
    );
    await main(["init", "--root", dir, "--template", "full"], { output: out });
    expect(await readFile(join(dir, "sverka.config.ts"), "utf8")).toContain(
      "eslint-disable no-new",
    );
    await main(["init", "--root", dir, "--detect", "--force"], {
      output: out,
    });
    expect(await readFile(join(dir, "sverka.config.ts"), "utf8")).toContain(
      "eslint-disable no-new",
    );
  });

  it("creates the root directory when --root does not exist", async () => {
    const nested = join(dir, "new", "project");
    const out = new CaptureWriter();
    const code = await main(["init", "--root", nested], { output: out });
    expect(code).toBe(0);
    expect(existsSync(join(nested, "sverka.config.ts"))).toBe(true);
    expect(existsSync(join(nested, "package.json"))).toBe(true);
  });

  it("fails with CONFIG_EXISTS (exit 2) when config exists without --force", async () => {
    const out = new CaptureWriter();
    // First init creates the config
    await main(["init", "--root", dir], { output: out });
    // Second init without --force
    const out2 = new CaptureWriter();
    const code = await main(["init", "--root", dir], { output: out2 });
    expect(code).toBe(2);
    expect(out2.stderrText).toContain("already exists");
  });

  it("--force overwrites an existing config", async () => {
    const out = new CaptureWriter();
    await main(["init", "--root", dir], { output: out });
    const out2 = new CaptureWriter();
    const code = await main(["init", "--root", dir, "--force"], {
      output: out2,
    });
    expect(code).toBe(0);
    expect(existsSync(join(dir, "sverka.config.ts"))).toBe(true);
  });

  it("--template minimal produces minimal config", async () => {
    const out = new CaptureWriter();
    const code = await main(["init", "--root", dir, "--template", "minimal"], {
      output: out,
    });
    expect(code).toBe(0);
    const content = await readFile(join(dir, "sverka.config.ts"), "utf8");
    expect(content).toContain("lint");
    expect(content).toContain("typecheck");
    expect(content).toContain("test");
  });

  it("--template full produces a fuller config", async () => {
    const out = new CaptureWriter();
    const code = await main(["init", "--root", dir, "--template", "full"], {
      output: out,
    });
    expect(code).toBe(0);
    const content = await readFile(join(dir, "sverka.config.ts"), "utf8");
    expect(content).toContain("Project");
  });

  it("--config with a relative path creates the file under root", async () => {
    const out = new CaptureWriter();
    const code = await main(
      ["init", "--root", dir, "--config", "config/sverka.config.ts"],
      { output: out },
    );
    expect(code).toBe(0);
    const configPath = join(dir, "config", "sverka.config.ts");
    expect(existsSync(configPath)).toBe(true);
  });

  it("--config with an absolute path creates the file at that path", async () => {
    const absDir = await makeTempDir();
    try {
      const absPath = join(absDir, "custom.config.ts");
      const out = new CaptureWriter();
      const code = await main(["init", "--root", dir, "--config", absPath], {
        output: out,
      });
      expect(code).toBe(0);
      expect(existsSync(absPath)).toBe(true);
      expect(existsSync(join(dir, "sverka.config.ts"))).toBe(false);
    } finally {
      await cleanupTempDir(absDir);
    }
  });

  it("--format json includes a numeric durationMs (not hardcoded 0)", async () => {
    const out = new CaptureWriter();
    const code = await main(["init", "--format", "json", "--root", dir], {
      output: out,
    });
    expect(code).toBe(0);
    const parsed = JSON.parse(out.stdoutText.trim());
    expect(parsed.command).toBe("init");
    expect(typeof parsed.durationMs).toBe("number");
    expect(parsed.durationMs).toBeGreaterThanOrEqual(0);
  });

  it("exits 3 when package.json is malformed", async () => {
    await writeFile(join(dir, "package.json"), "not json", "utf8");
    const out = new CaptureWriter();
    const code = await main(["init", "--root", dir], { output: out });
    expect(code).toBe(3);
    expect(out.stderrText).toContain("package.json");
  });

  it("--detect generates a config from package.json scripts that validates clean", async () => {
    await initGitRepo(dir);
    await writeFile(
      join(dir, "package.json"),
      JSON.stringify({
        name: "fixture",
        packageManager: "npm@11.0.0",
        scripts: {
          typecheck: "echo typecheck-ok",
          lint: "echo lint-ok",
          test: "echo test-ok",
        },
      }),
      "utf8",
    );
    await writeFile(join(dir, "index.ts"), "export const x = 1;\n", "utf8");

    const out = new CaptureWriter();
    const code = await main(["init", "--detect", "--root", dir], {
      output: out,
    });
    expect(code).toBe(0);
    expect(out.stdoutText).toContain("template: detect");

    const content = await readFile(join(dir, "sverka.config.ts"), "utf8");
    expect(content).toMatch(
      /new ShellStep\(ci, "typecheck", \{ command: "npm run typecheck" \}\);/,
    );
    expect(content).toMatch(
      /new ShellStep\(ci, "lint", \{ command: "npm run lint" \}\);/,
    );
    expect(content).toMatch(
      /new ShellStep\(ci, "test", \{ command: "npm run test" \}\);/,
    );
    expect(content).toContain('roots: ["typecheck", "lint", "test"]');

    // The generated config must load and validate with no warnings.
    const vout = new CaptureWriter();
    const vcode = await main(["validate", "--root", dir], { output: vout });
    expect(vcode).toBe(0);
    expect(vout.stderrText).not.toContain("warning");
  });

  it("--detect mirrors nx targetDefaults dependencies into step edges", async () => {
    // regression (#472): flat detection ignores the dependency graph nx
    // already knows — a repo whose tests need build artifacts went red on
    // the first generated run. nx.json targetDefaults is the honest source
    // of truth for same-project target ordering.
    await writeFile(
      join(dir, "package.json"),
      JSON.stringify({
        name: "x",
        scripts: {
          build: "nx run-many -t build",
          test: "nx run-many -t test",
          lint: "nx run-many -t lint",
        },
      }),
    );
    await writeFile(
      join(dir, "nx.json"),
      JSON.stringify({
        targetDefaults: {
          build: { dependsOn: ["^build"] },
          test: { dependsOn: ["build"] },
        },
      }),
    );
    await initGitRepo(dir);
    const out = new CaptureWriter();
    const code = await main(["init", "--root", dir, "--detect"], {
      output: out,
    });
    expect(code).toBe(0);
    const content = await readFile(join(dir, "sverka.config.ts"), "utf8");
    // test depends on build within the project; ^build is cross-project
    // and must NOT appear as a step edge
    expect(content).toMatch(
      /new ShellStep\(ci, "test", \{[^}]*dependsOn: \["build"\]/,
    );
    expect(content).not.toContain("^build");
  });

  it("--detect drops nx edges to targets that are not detected checks", async () => {
    // regression: an edge naming an undetected target would emit a dependsOn
    // reference to a step that does not exist, producing an invalid config
    await writeFile(
      join(dir, "package.json"),
      JSON.stringify({
        name: "nx-filter-fixture",
        scripts: { test: "echo test" },
      }),
      "utf8",
    );
    await writeFile(
      join(dir, "nx.json"),
      JSON.stringify({
        targetDefaults: {
          test: {
            dependsOn: ["build", { target: "codegen", projects: "self" }],
          },
        },
      }),
      "utf8",
    );
    await initGitRepo(dir);
    const out = new CaptureWriter();
    const code = await main(["init", "--root", dir, "--detect"], {
      output: out,
    });
    expect(code).toBe(0);
    const content = await readFile(join(dir, "sverka.config.ts"), "utf8");
    // neither build nor codegen is a detected check — no edge survives
    expect(content).not.toContain("dependsOn");
  });

  it("--detect reads object-form same-project deps and glob defaults", async () => {
    // nx object form ({ target, projects: "self" }) is a same-project edge;
    // "*" defaults apply to every target
    await writeFile(
      join(dir, "package.json"),
      JSON.stringify({
        name: "nx-obj-fixture",
        scripts: { build: "echo build", test: "echo test" },
      }),
      "utf8",
    );
    await writeFile(
      join(dir, "nx.json"),
      JSON.stringify({
        targetDefaults: {
          "*": { dependsOn: [] },
          test: { dependsOn: [{ target: "build", projects: "self" }] },
        },
      }),
      "utf8",
    );
    await initGitRepo(dir);
    const out = new CaptureWriter();
    const code = await main(["init", "--root", dir, "--detect"], {
      output: out,
    });
    expect(code).toBe(0);
    const content = await readFile(join(dir, "sverka.config.ts"), "utf8");
    expect(content).toMatch(
      /new ShellStep\(ci, "test", \{[^}]*dependsOn: \["build"\]/,
    );
  });

  it("--detect: an exact target default overrides the wildcard entirely", async () => {
    // nx precedence — exact replaces glob, never merges: a target whose
    // exact entry lists no deps must not inherit the wildcard edges,
    // even when the wildcard edge names a detected check
    await writeFile(
      join(dir, "package.json"),
      JSON.stringify({
        name: "nx-override-fixture",
        scripts: { build: "echo build", test: "echo test" },
      }),
      "utf8",
    );
    await writeFile(
      join(dir, "nx.json"),
      JSON.stringify({
        targetDefaults: {
          "*": { dependsOn: ["build"] },
          test: { dependsOn: [] },
        },
      }),
      "utf8",
    );
    await initGitRepo(dir);
    const out = new CaptureWriter();
    const code = await main(["init", "--root", dir, "--detect"], {
      output: out,
    });
    expect(code).toBe(0);
    const content = await readFile(join(dir, "sverka.config.ts"), "utf8");
    expect(content).not.toContain("dependsOn");
  });

  it("--detect works without a git repository", async () => {
    await writeFile(
      join(dir, "package.json"),
      JSON.stringify({
        name: "fixture",
        scripts: { lint: "echo lint-ok", test: "echo test-ok" },
      }),
      "utf8",
    );

    const out = new CaptureWriter();
    const code = await main(["init", "--detect", "--root", dir], {
      output: out,
    });
    expect(code).toBe(0);
    expect(out.stdoutText).toContain("template: detect");

    const content = await readFile(join(dir, "sverka.config.ts"), "utf8");
    expect(content).toContain('"lint"');
    expect(content).toContain('"test"');
    expect(content).not.toContain('"typecheck"');
  });

  it("--detect emits steps only for scripts that exist in package.json", async () => {
    await writeFile(
      join(dir, "package.json"),
      JSON.stringify({
        name: "fixture",
        scripts: { lint: "echo lint-ok", build: "echo build-ok" },
      }),
      "utf8",
    );

    const out = new CaptureWriter();
    const code = await main(["init", "--detect", "--root", dir], {
      output: out,
    });
    expect(code).toBe(0);

    const content = await readFile(join(dir, "sverka.config.ts"), "utf8");
    expect(content).toContain('"lint"');
    expect(content).toContain('"build"');
    expect(content).not.toContain('"typecheck"');
    expect(content).not.toContain('"test"');
  });

  it("declares an installable @sverka/workflow dep (not bare *)", async () => {
    const out = new CaptureWriter();
    const code = await main(["init", "--root", dir], { output: out });
    expect(code).toBe(0);

    const pkg = JSON.parse(
      await readFile(join(dir, "package.json"), "utf8"),
    ) as { devDependencies?: Record<string, string> };
    const spec = pkg.devDependencies?.["@sverka/workflow"];
    expect(spec).toBeDefined();
    expect(spec).not.toBe("*");
    expect(spec).toMatch(/^(workspace:\*|link:|file:|\^)/);
  });

  it("replaces a malformed non-string @sverka/workflow dep with a usable spec", async () => {
    await writeFile(
      join(dir, "package.json"),
      JSON.stringify({
        name: "fixture",
        devDependencies: { "@sverka/workflow": 123 },
      }),
      "utf8",
    );

    const out = new CaptureWriter();
    const code = await main(["init", "--root", dir], { output: out });
    expect(code).toBe(0);

    const pkg = JSON.parse(
      await readFile(join(dir, "package.json"), "utf8"),
    ) as { devDependencies?: Record<string, string> };
    const spec = pkg.devDependencies?.["@sverka/workflow"];
    expect(typeof spec).toBe("string");
    expect(spec).toMatch(/^(workspace:\*|link:|file:|\^)/);
  });
});
