import { spawnSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";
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
      env: {
        YARN_ENABLE_SCRIPTS: "false",
        YARN_IGNORE_SCRIPTS: "true",
        // a checkout-controlled yarnPath in .yarnrc.yml would redirect the
        // yarn binary itself into repo-supplied code — the env key is
        // yarn's supported neutralization
        YARN_IGNORE_PATH: "1",
      },
    };
  }
  return { args: ["--ignore-scripts"], env: {} };
}

/**
 * Resolve the package-manager executable on PATH. Entries are resolved
 * to absolute paths (a relative PATH entry must not become a checkout-
 * relative lookup), and on POSIX only executable regular files count.
 * Returns undefined when the manager is not installed.
 */
function resolveOnPath(pm: PmName): string | undefined {
  const pathEnv = process.env.PATH ?? "";
  for (const entry of pathEnv.split(delimiter)) {
    if (entry === "") continue;
    const full = resolve(entry, pm);
    try {
      const st = statSync(full);
      // a directory named `npm` in an early PATH entry must not shadow
      // the real binary later in the list
      if (!st.isFile()) continue;
      // POSIX: the mode bits are the honest executable check —
      // accessSync(X_OK) agrees but costs a second syscall
      if (process.platform !== "win32" && (st.mode & 0o111) === 0) continue;
      return full;
    } catch {
      continue;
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
  // package managers are .cmd shims on Windows, which cannot spawn
  // without a shell — and every shell-mediated form is an uncontrolled-
  // command-line finding that is right. The manual command is one line;
  // skip honestly instead of half-solving the platform.
  if (process.platform === "win32") {
    output.errorLine(
      `warning: automatic install is unsupported on Windows — run \`${pm} install\` manually to install the declared @sverka/workflow dependency`,
    );
    return false;
  }
  const binary = resolveOnPath(pm);
  if (binary === undefined) {
    output.errorLine(
      `warning: \`${pm}\` not found on PATH — run \`${pm} install\` manually to install the declared @sverka/workflow dependency`,
    );
    return false;
  }
  const suppression = scriptSuppression(pm);
  // stdio is ignored for output-safety, so say the install started —
  // otherwise init looks hung for the whole duration of a slow registry
  output.errorLine(
    `installing dependencies with ${pm} (lifecycle scripts suppressed)...`,
  );
  const result = spawnSync(binary, ["install", ...suppression.args], {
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
