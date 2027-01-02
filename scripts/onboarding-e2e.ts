/**
 * Onboarding end-to-end gate — masterplan phase 0 exit criterion.
 *
 * For each fixture project shape the full chain must pass without a single
 * manual edit: `init --detect` produces a config, the config loads, and
 * `sverka run` exits green. Fixtures use echo-only scripts so the gate
 * exercises the chain, not the ecosystem.
 *
 * Install coverage split: the npm fixture carries a lockfile and exercises
 * the real auto-install against the registry — the exact chain a user hits.
 * The nx/bun fixtures skip install state and link the local workflow build
 * instead: their purpose is detection fidelity (edges, pm detection), and
 * the link resolves through the repo's own node_modules, so no network.
 */
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  symlinkSync,
  existsSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const repoRoot = resolve(import.meta.dirname, "..");
const bin = join(repoRoot, "packages/cli/src/bin.ts");

interface Fixture {
  name: string;
  lockfile?: string;
  nx?: boolean;
  pm?: string;
  expectDependsOn?: boolean;
}

const FIXTURES: Fixture[] = [
  { name: "node-plain", lockfile: "package-lock.json" },
  { name: "nx-monorepo", nx: true, expectDependsOn: true },
  { name: "bun-project", lockfile: undefined, pm: "bun" },
];

class FixtureFailure extends Error {}

function fail(msg: string): never {
  throw new FixtureFailure(msg);
}

function run(cmd: string[], cwd: string, what: string): void {
  const r = spawnSync(cmd[0]!, cmd.slice(1), {
    cwd,
    stdio: "pipe",
    timeout: 420_000,
  });
  if (r.status !== 0) {
    console.error((r.stderr ?? "").toString().slice(-1500));
    fail(`${what} exited ${r.status}`);
  }
}

function writeFixture(dir: string, f: Fixture): void {
  const scripts: Record<string, string> = {
    lint: "echo lint-ok",
    typecheck: "echo typecheck-ok",
    test: "echo test-ok",
    build: "echo build-ok",
  };
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify(
      { name: `fixture-${f.name}`, version: "0.0.0", scripts },
      null,
      2,
    ),
  );
  if (f.lockfile !== undefined) {
    writeFileSync(join(dir, f.lockfile), "{}");
  }
  // pm detection travels through the packageManager field: a lockfile
  // would count as install state and trigger a real networked install,
  // which is the npm fixture's job — here we only need detection fidelity
  if (f.pm === "bun") {
    const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as {
      packageManager?: string;
    };
    pkg.packageManager = "bun@1.2.0";
    writeFileSync(join(dir, "package.json"), JSON.stringify(pkg, null, 2));
  }
  if (f.nx) {
    writeFileSync(
      join(dir, "nx.json"),
      JSON.stringify({ targetDefaults: { test: { dependsOn: ["build"] } } }),
    );
  }
}

function linkLocalWorkflow(dir: string): void {
  const scope = join(dir, "node_modules", "@sverka");
  mkdirSync(scope, { recursive: true });
  // symlinked package realpaths into this repo, so its own dependency
  // (constructs) resolves through the repo's node_modules — no network
  symlinkSync(
    join(repoRoot, "packages/workflow"),
    join(scope, "workflow"),
    "dir",
  );
}

const failures: string[] = [];
for (const fixture of FIXTURES) {
  const dir = mkdtempSync(join(tmpdir(), `sverka-e2e-${fixture.name}-`));
  try {
    writeFixture(dir, fixture);
    run(["git", "init", "-q"], dir, `${fixture.name}: git init`);

    run(
      ["bun", bin, "init", "--root", dir, "--detect"],
      dir,
      `${fixture.name}: init`,
    );

    const configPath = join(dir, "sverka.config.ts");
    if (!existsSync(configPath)) fail(`${fixture.name}: no config generated`);
    const config = readFileSync(configPath, "utf8");
    if (!config.includes("eslint-disable no-new")) {
      fail(`${fixture.name}: generated config misses the no-new header`);
    }
    if (fixture.expectDependsOn && !config.includes("dependsOn")) {
      fail(`${fixture.name}: nx targetDefaults edges missing from config`);
    }
    if (fixture.pm === "bun" && !config.includes("bun run")) {
      fail(
        `${fixture.name}: packageManager detection lost — commands are not bun run`,
      );
    }

    const installed = existsSync(
      join(dir, "node_modules", "@sverka", "workflow"),
    );
    if (!installed) linkLocalWorkflow(dir);

    const runResult = spawnSync(
      "bun",
      [bin, "run", "--root", dir, "--format", "json"],
      { cwd: dir, stdio: "pipe", timeout: 420_000 },
    );
    if (runResult.status !== 0) {
      console.error(runResult.stderr.toString().slice(-1500));
      fail(`${fixture.name}: sverka run exited ${runResult.status}`);
    }
    let report: { data?: { steps?: { status: string; stepId?: string }[] } };
    try {
      report = JSON.parse(runResult.stdout.toString()) as typeof report;
    } catch {
      fail(`${fixture.name}: stdout is not clean JSON`);
    }
    const steps = report.data?.steps ?? [];
    if (steps.length === 0) fail(`${fixture.name}: run executed no steps`);
    const failedSteps = steps.filter((s) => s.status !== "succeeded");
    if (failedSteps.length > 0) {
      fail(
        `${fixture.name}: steps not green: ${failedSteps.map((s) => s.stepId).join(", ")}`,
      );
    }
    console.log(
      `onboarding-e2e: ${fixture.name} — init→run green (${steps.length} steps)`,
    );
  } catch (err) {
    // every fixture reports — a first-failure exit would hide whether the
    // others pass, and the shapes are independent by design
    failures.push(
      `${fixture.name}: ${err instanceof Error ? err.message : String(err)}`,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
if (failures.length > 0) {
  for (const f of failures) console.error(`onboarding-e2e: FAIL — ${f}`);
  process.exit(1);
}
console.log("onboarding-e2e: all fixtures green");
