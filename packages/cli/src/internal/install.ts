import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { OutputWriter } from "../types.js";
import type { PmName } from "./config.js";

const LOCKFILES = [
  "package-lock.json",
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
 * Run `<pm> install` in the project root. Best-effort: a failure warns
 * with the exact manual command instead of failing init — the config is
 * written and correct, only the dependency tree is missing. Returns true
 * when the install succeeded.
 */
export function installDependencies(
  root: string,
  pm: PmName,
  output: OutputWriter,
): boolean {
  // --ignore-scripts: init runs inside checkouts the user did not write —
  // lifecycle hooks (preinstall/postinstall/prepare) are arbitrary code
  // with the user's permissions, and a scaffolding step must never execute
  // them implicitly. Consumers whose builds need hooks run the full
  // install themselves; the dependency tree resolves either way.
  const result = spawnSync(pm, ["install", "--ignore-scripts"], {
    cwd: root,
    stdio: "pipe",
    timeout: 300_000,
  });
  if (result.status === 0) return true;
  const detail = (result.stderr ?? "").toString().trim().split("\n")[0];
  output.errorLine(
    `warning: \`${pm} install\` failed${detail ? ` (${detail})` : ""} — run it manually to install the declared @sverka/workflow dependency`,
  );
  return false;
}
