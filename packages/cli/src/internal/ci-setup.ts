import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { GithubStep, GithubTargetConfig } from "@sverka/compiler";

/**
 * Detect the toolchain setup a generated GitHub workflow needs on a clean
 * runner: the package-manager action + dependency install, and recursive
 * submodule checkout when the repo has .gitmodules.
 *
 * The declared `packageManager` version is honored where the toolchain
 * supports it: `bun-version` for bun, Corepack for pnpm/yarn (both read the
 * `packageManager` field), and an explicit global install for npm.
 *
 * Always emits `checkoutWith` with `persist-credentials: false` —
 * generated YAML never persists the GITHUB_TOKEN, even when nothing else
 * was detected.
 */
export function detectCiSetup(root: string): GithubTargetConfig {
  const setup = detectPackageManagerSetup(root);
  // Least privilege on every generated workflow — persisted checkout
  // credentials leave the GITHUB_TOKEN readable by later steps.
  const checkoutWith = existsSync(join(root, ".gitmodules"))
    ? { "persist-credentials": false, submodules: "recursive" }
    : { "persist-credentials": false };
  return {
    ...(setup.length > 0 ? { setup } : {}),
    checkoutWith,
  };
}

function detectPackageManagerSetup(root: string): GithubStep[] {
  const { name, version } = detectPackageManager(root);
  if (name === "bun") return bunSteps(version);
  if (name === undefined) return [];
  const node = setupNodeStep(root);
  switch (name) {
    case "pnpm":
      return pnpmSteps(version, node);
    case "yarn":
      return yarnSteps(version, node);
    case "npm":
      return npmSteps(root, version, node);
    default:
      return [];
  }
}

/** setup-node step — pinned specs narrow to their major, floor ranges compile to lts. */
function setupNodeStep(root: string): GithubStep {
  return {
    name: "Setup Node",
    uses: "actions/setup-node@v7",
    with: { "node-version": nodeVersion(root) },
  };
}

/** The engines field is a compatibility floor, not a toolchain pin:
 * `>=22` means "works on 22 and up", and handing the range to
 * setup-node either installs a canary or fails outright when the floor
 * exceeds every released line (a repo declaring `>=26.4` before node 26
 * exists compiles a workflow that can never run). Pinned specs —
 * exact versions, x-ranges, caret/tilde within one major — constrain
 * the major meaningfully and pass through as that major; open ranges
 * compile to the current LTS. */
function nodeVersion(root: string): string {
  try {
    const raw = readFileSync(join(root, "package.json"), "utf8");
    const engines = (JSON.parse(raw) as { engines?: { node?: unknown } })
      .engines?.node;
    if (typeof engines === "string" && engines.trim() !== "") {
      const spec = engines.trim();
      // Narrow to a major only when the entire spec is one simple version
      // form — optional v/=/~/^ prefix, digits-or-wildcard components.
      // Anchored end-to-end: compound ranges (^18 || >=20), open floors
      // (>=18), hyphen ranges and bare * cannot match and fall to lts/*.
      const m = /^[v=~^]?\s*(\d+)(?:\.(\d+|x|X|\*))?(?:\.(\d+|x|X|\*))?$/.exec(
        spec,
      );
      if (m !== null) {
        const wild = (v: string | undefined) =>
          v === "x" || v === "X" || v === "*";
        // a wildcard component with a concrete digit after it (20.x.0) is
        // malformed — not a pin, run on lts/*
        const malformed = wild(m[2]) && m[3] !== undefined && !wild(m[3]);
        if (!malformed) return m[1]!;
      }
    }
  } catch {
    // fall through to lts
  }
  return "lts/*";
}

function bunSteps(version?: string): GithubStep[] {
  return [
    {
      name: "Setup Bun",
      uses: "oven-sh/setup-bun@v2",
      ...(version ? { with: { "bun-version": version } } : {}),
    },
    {
      name: "Install dependencies",
      run: "bun install --frozen-lockfile --ignore-scripts",
    },
  ];
}

function pnpmSteps(
  version: string | undefined,
  node: GithubStep,
): GithubStep[] {
  // pnpm/action-setup reads the version from the packageManager field;
  // the version input is required when the field is absent.
  return [
    {
      name: "Setup pnpm",
      uses: "pnpm/action-setup@v4",
      ...(version ? {} : { with: { version: "latest" } }),
    },
    node,
    {
      name: "Install dependencies",
      run: "pnpm install --frozen-lockfile --ignore-scripts",
    },
  ];
}

function yarnSteps(
  version: string | undefined,
  node: GithubStep,
): GithubStep[] {
  // Corepack activates the yarn version declared in packageManager.
  return [
    node,
    ...(version
      ? [{ name: "Enable Corepack", run: "corepack enable" } as GithubStep]
      : []),
    { name: "Install dependencies", run: "yarn install" },
  ];
}

function npmSteps(
  root: string,
  version: string | undefined,
  node: GithubStep,
): GithubStep[] {
  return [
    node,
    ...(version
      ? [
          {
            name: "Pin npm",
            run: `npm install -g "npm@${version}"`,
          } as GithubStep,
        ]
      : []),
    {
      name: "Install dependencies",
      run: existsSync(join(root, "package-lock.json"))
        ? "npm ci --ignore-scripts"
        : "npm install --ignore-scripts",
    },
  ];
}

interface DetectedPm {
  name: "bun" | "pnpm" | "yarn" | "npm";
  version?: string;
}

function detectPackageManager(root: string): Partial<DetectedPm> {
  const declared = packageManagerField(root);
  if (declared) return declared;
  if (
    existsSync(join(root, "bun.lock")) ||
    existsSync(join(root, "bun.lockb"))
  ) {
    return { name: "bun" };
  }
  if (existsSync(join(root, "pnpm-lock.yaml"))) return { name: "pnpm" };
  if (existsSync(join(root, "yarn.lock"))) return { name: "yarn" };
  if (existsSync(join(root, "package-lock.json"))) return { name: "npm" };
  if (existsSync(join(root, "package.json"))) return { name: "npm" };
  return {};
}

function packageManagerField(root: string): DetectedPm | undefined {
  try {
    const raw = readFileSync(join(root, "package.json"), "utf8");
    const pm = (JSON.parse(raw) as { packageManager?: unknown }).packageManager;
    if (typeof pm !== "string") return undefined;
    const [name, version] = pm.split("@");
    if (
      name === "bun" ||
      name === "pnpm" ||
      name === "yarn" ||
      name === "npm"
    ) {
      return version !== undefined ? { name, version } : { name };
    }
  } catch {
    // no readable package.json — fall through to lockfile detection
  }
  return undefined;
}
