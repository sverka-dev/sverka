import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { OutputWriter } from "../types.js";
import type { PmName } from "./config.js";

const LOCKFILES = [
  "package-lock.json",
  "npm-shrinkwrap.json",
  "bun.lock",
  "bun.lockb",
  "pnpm-lock.yaml",
  "yarn.lock",
];

/**
 * Whether init should run the package-manager install after writing the
 * @sverka/workflow dependency. True when the project has install state —
 * a lockfile or node_modules — because then the consumer's typecheck and
 * lint tooling resolve dependencies from the existing tree immediately,
 * and a declared-but-absent dep is broken state (#471). A bare directory
 * has no install state: the consumer's own first install picks the dep
 * up, and spawning one here would only surprise.
 */
export function shouldAutoInstall(root: string): boolean {
  if (existsSync(join(root, "node_modules"))) return true;
  return LOCKFILES.some((f) => existsSync(join(root, f)));
}

/**
 * Script suppression per package manager. init runs inside checkouts the
 * user did not write — lifecycle hooks (preinstall/postinstall/prepare)
 * are arbitrary code with the user's permissions, and a scaffolding step
 * must never execute them implicitly. npm/pnpm/bun take a CLI flag; yarn
 * berry REMOVED the flag in favor of configuration (yarnpkg/berry#1679),
 * so yarn suppression travels through the environment — the berry key
 * and the classic key are both set, each is inert in the other line.
 * Consumers whose builds need hooks run the full install themselves;
 * the dependency tree resolves either way.
 */
function scriptSuppression(pm: PmName): {
  args: string[];
  env: Record<string, string>;
} {
  if (pm === "yarn") {
    return {
      args: [],
      env: { YARN_ENABLE_SCRIPTS: "false", YARN_IGNORE_SCRIPTS: "true" },
    };
  }
  return { args: ["--ignore-scripts"], env: {} };
}

/**
 * Run `<pm> install` in the project root. Best-effort: a failure warns
 * with the exact manual command instead of failing init — the config is
 * written and correct, only the dependency tree is missing. Returns true
 * when the install succeeded.
 *
 * stdio is ignored rather than piped: package-manager output is a
 * credential-leak surface (registry tokens appear in error text) and
 * piped output caps at maxBuffer, killing noisy-but-working installs.
 * A failed manual rerun gives the user full diagnostics.
 */
export function installDependencies(
  root: string,
  pm: PmName,
  output: OutputWriter,
): boolean {
  const suppression = scriptSuppression(pm);
  const result = spawnSync(pm, ["install", ...suppression.args], {
    cwd: root,
    stdio: "ignore",
    timeout: 300_000,
    env: { ...process.env, ...suppression.env },
    // npm/pnpm/yarn resolve to .cmd shims on Windows, which plain spawn
    // cannot execute; the args carry no user input, so shell expansion
    // is safe here
    shell: process.platform === "win32",
  });
  if (result.status === 0) return true;
  const cause = result.error !== undefined ? ` (${result.error.message})` : "";
  output.errorLine(
    `warning: \`${pm} install\` failed${cause} — run it manually to install the declared @sverka/workflow dependency`,
  );
  return false;
}
