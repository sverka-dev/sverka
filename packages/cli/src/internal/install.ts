import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter } from "node:path";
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
 * Resolve the package-manager executable on PATH to an absolute path.
 * .cmd/.bat/.exe shims are tried on Windows, the bare name elsewhere.
 * Returns undefined when the manager is not installed.
 */
function resolveOnPath(pm: PmName): string | undefined {
  const pathEnv = process.env.PATH ?? "";
  const candidates =
    process.platform === "win32"
      ? [`${pm}.cmd`, `${pm}.exe`, `${pm}.bat`, pm]
      : [pm];
  for (const entry of pathEnv.split(delimiter)) {
    if (entry === "") continue;
    for (const name of candidates) {
      const full = join(entry, name);
      if (existsSync(full)) return full;
    }
  }
  return undefined;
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
  const binary = resolveOnPath(pm);
  if (binary === undefined) {
    output.errorLine(
      `warning: \`${pm}\` not found on PATH — run \`${pm} install\` manually to install the declared @sverka/workflow dependency`,
    );
    return false;
  }
  const suppression = scriptSuppression(pm);
  // Absolute path always: bare-name resolution on Windows searches the
  // current directory, so a checkout carrying a same-named executable
  // would run as the user. .cmd shims cannot spawn without a shell, so
  // on Windows the resolved path goes to the shell pre-quoted (paths
  // under Program Files carry spaces); arguments are fixed constants.
  const args = ["install", ...suppression.args];
  // .cmd shims cannot be spawned directly on Windows — they need cmd.exe.
  // The command line is safe to assemble by hand: every element is either
  // a fixed constant or a PATH-resolved absolute filesystem path, and the
  // path is double-quoted for the spaces under Program Files.
  const isWindows = process.platform === "win32";
  const result = isWindows
    ? spawnSync(
        process.env.ComSpec ?? "cmd.exe",
        ["/d", "/s", "/c", `"${binary}" ${args.join(" ")}`],
        {
          cwd: root,
          stdio: "ignore",
          timeout: 300_000,
          env: { ...process.env, ...suppression.env },
        },
      )
    : spawnSync(binary, args, {
        cwd: root,
        stdio: "ignore",
        timeout: 300_000,
        env: { ...process.env, ...suppression.env },
      });
  if (result.status === 0) return true;
  const cause = result.error !== undefined ? ` (${result.error.message})` : "";
  output.errorLine(
    `warning: \`${pm} install\` failed${cause} — run it manually to install the declared @sverka/workflow dependency`,
  );
  return false;
}
