import { existsSync } from "node:fs";
import { constants } from "node:fs";
import { lstat, mkdir, open, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import type { GlobalFlags, OutputWriter } from "../types.js";
import { CliError, ExitCode } from "../types.js";
import type { WriteFileOptions } from "node:fs";
import {
  detectPackageManager,
  ensureConstructsDependency,
  loadConfig,
} from "../internal/config.js";
import { installDependencies, shouldAutoInstall } from "../internal/install.js";
import { synthesize } from "@sverka/workflow";
import type { PmName } from "../internal/config.js";
import { detectProjectChecks } from "../internal/detect.js";

/** Args parsed for the init command. */
export interface InitArgs {
  template?: string | undefined;
  force?: boolean;
  detect?: boolean;
}

function buildMinimalTemplate(pm: PmName): string {
  return [
    "/* eslint-disable no-new -- sverka authoring DSL: constructors register",
    "   themselves into the pipeline graph as a side effect; the values are",
    "   the registrations, there is nothing to assign. */",
    'import { Project, Pipeline, ShellStep, Entry } from "@sverka/workflow";',
    "",
    'const proj = new Project("verify");',
    'const ci = new Pipeline(proj, "ci");',
    `new ShellStep(ci, "lint", { command: "${pm} run lint" });`,
    `new ShellStep(ci, "typecheck", { command: "${pm} run typecheck" });`,
    `new ShellStep(ci, "test", { command: "${pm} run test" });`,
    'new Entry(ci, "on-push", { trigger: { kind: "push" }, roots: ["lint", "typecheck", "test"] });',
    "",
    "export default proj;",
    "",
  ].join("\n");
}

function buildFullTemplate(pm: PmName): string {
  return [
    "/* eslint-disable no-new -- sverka authoring DSL: constructors register",
    "   themselves into the pipeline graph as a side effect; the values are",
    "   the registrations, there is nothing to assign. */",
    'import { Project, Pipeline, ShellStep, Entry } from "@sverka/workflow";',
    "",
    'const proj = new Project("verify");',
    'const ci = new Pipeline(proj, "ci");',
    `new ShellStep(ci, "lint", { command: "${pm} run lint" });`,
    `new ShellStep(ci, "typecheck", { command: "${pm} run typecheck" });`,
    `new ShellStep(ci, "test", { command: "${pm} run test" });`,
    `new ShellStep(ci, "build", { command: "${pm} run build" });`,
    'new Entry(ci, "on-push", { trigger: { kind: "push" }, roots: ["lint", "typecheck", "test", "build"] });',
    "",
    "export default proj;",
    "",
  ].join("\n");
}

/** Build a config from detected checks (planner + package.json scripts). */
async function buildDetectedTemplate(root: string): Promise<string | null> {
  const checks = await detectProjectChecks(root);
  if (checks.length === 0) return null;

  const stepLines = checks.map((c) => {
    const id = JSON.stringify(c.checkId);
    const cmd = JSON.stringify(c.command);
    const props: string[] = [`command: ${cmd}`];
    if (c.sarifOutput !== undefined) {
      const outputsDecl =
        "{ " +
        JSON.stringify(c.sarifOutput) +
        ': { type: "artifact", fromStdout: true } }';
      props.push(`outputs: ${outputsDecl}`);
    }
    if (c.dependsOn !== undefined && c.dependsOn.length > 0) {
      const deps = `[${c.dependsOn.map((x) => JSON.stringify(x)).join(", ")}]`;
      props.push(`dependsOn: ${deps}`);
    }
    return `new ShellStep(ci, ${id}, { ${props.join(", ")} });`;
  });
  const rootList = checks.map((c) => JSON.stringify(c.checkId)).join(", ");

  return [
    "/* eslint-disable no-new -- sverka authoring DSL: constructors register",
    "   themselves into the pipeline graph as a side effect; the values are",
    "   the registrations, there is nothing to assign. */",
    'import { Project, Pipeline, ShellStep, Entry, push } from "@sverka/workflow";',
    "",
    'const proj = new Project("verify");',
    'const ci = new Pipeline(proj, "ci");',
    ...stepLines,
    `new Entry(ci, "on-push", { trigger: push(), roots: [${rootList}] });`,
    "",
    "export default proj;",
    "",
  ].join("\n");
}

/** Resolve and validate the template name, returning its file content. */
function resolveTemplateContent(template: string, pm: PmName): string {
  if (template !== "minimal" && template !== "full") {
    throw new CliError(
      `invalid template: ${template} (expected minimal|full)`,
      "INVALID_FLAG",
      ExitCode.UsageError,
    );
  }
  return template === "full" ? buildFullTemplate(pm) : buildMinimalTemplate(pm);
}

/** Write the config file, creating parent directories and using exclusive create when not forcing. */
async function writeConfig(
  configPath: string,
  content: string,
  force: boolean,
): Promise<void> {
  if (existsSync(configPath) && !force) {
    throw new CliError(
      `config already exists: ${configPath} (use --force to overwrite)`,
      "CONFIG_EXISTS",
      ExitCode.UsageError,
    );
  }
  // Use exclusive create (wx) when not forcing to close the TOCTOU race
  // between existsSync and writeFile. With --force, use standard write.
  const flags: WriteFileOptions = force
    ? "utf8"
    : { encoding: "utf8", flag: "wx" };
  try {
    await mkdir(dirname(configPath), { recursive: true });
    await writeFile(configPath, content, flags);
  } catch (e) {
    if (
      e instanceof Error &&
      "code" in e &&
      (e as { code: string }).code === "EEXIST"
    ) {
      throw new CliError(
        `config already exists: ${configPath} (use --force to overwrite)`,
        "CONFIG_EXISTS",
        ExitCode.UsageError,
        e,
      );
    }
    throw e;
  }
}

/** Scaffold `.sverka/` into the root .gitignore — generated reports and
 * run artifacts must never reach consumer lint/format gates or git.
 * Creates the file when missing, appends when absent, never duplicates. */
async function ensureGitignoreArtifactDir(
  root: string,
  output: OutputWriter,
): Promise<void> {
  const path = join(root, ".gitignore");
  const fh = await openGitignoreNofollow(path, output);
  if (fh === null) return;
  try {
    const existing = fh !== undefined ? await fh.readFile("utf8") : "";
    const lines = existing.split("\n").map((l) => l.trim());
    if (lines.includes(".sverka/") || lines.includes(".sverka")) return;
    // the comment documents the carve-out: content a consumer intentionally
    // commits under .sverka/ (agentic config surfaces) stays committable via
    // a negation pattern, same as sverka's own repo does for examples/
    const block =
      "# sverka run artifacts — carve out committed content with !path lines\n" +
      ".sverka/\n";
    const addition =
      existing === "" || existing.endsWith("\n") ? block : `\n${block}`;
    if (fh !== undefined) {
      await fh.appendFile(addition, "utf8");
    } else {
      // no file existed at open time — create exclusively, never overwrite
      await writeFile(path, addition, { flag: "wx" });
    }
  } finally {
    await fh?.close();
  }
}

/** Open `.gitignore` without ever following a symlink.
 * Returns the handle, undefined when the file does not exist, or null when
 * it is a symlink (a warning is emitted and the caller skips scaffolding).
 *
 * Symlink rejection is layered: lstat catches it on every platform —
 * O_NOFOLLOW is undefined on some (Windows), where the open-flag layer
 * silently disappears — and the flag closes the lstat-to-open race where
 * it exists. Writes then go through the single file descriptor, which a
 * post-open path swap cannot redirect. */
async function openGitignoreNofollow(
  path: string,
  output: OutputWriter,
): Promise<Awaited<ReturnType<typeof open>> | null | undefined> {
  const warnSymlink = () =>
    output.errorLine(
      `warning: ${path} is a symlink — skipping .gitignore scaffolding, add .sverka/ manually`,
    );
  try {
    if ((await lstat(path)).isSymbolicLink()) {
      warnSymlink();
      return null;
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  try {
    // Race-immune by construction: O_NOFOLLOW rejects a symlinked path at
    // open time (ELOOP), and every subsequent read/append goes through this
    // single file descriptor, which a post-open path swap cannot redirect.
    // The lstat above exists only for platforms without O_NOFOLLOW, never
    // as the correctness layer.
    // codeql[js/file-system-race]
    return await open(path, constants.O_RDWR | (constants.O_NOFOLLOW ?? 0));
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ELOOP") {
      warnSymlink();
      return null;
    }
    if (code === "ENOENT") return undefined;
    if (code === "EACCES" || code === "EPERM") {
      // auxiliary scaffolding must never fail init itself — a read-only
      // .gitignore simply means the consumer manages it deliberately
      output.errorLine(
        `warning: ${path} is not writable — skipping .gitignore scaffolding, add .sverka/ manually`,
      );
      return null;
    }
    throw err;
  }
}

/** Emit the init result in the requested output format. */
/**
 * Validation loop: load the config init just wrote and report what will
 * run. A config that loads is proof onboarding worked; a failure is
 * expected state when the dependency install was skipped or failed —
 * the user was already warned — so the loop warns instead of failing.
 * Human-oriented lines print in text format only: json consumers read
 * stdout as data, and stderr progress would duplicate the hint in the
 * structured result.
 */
async function emitValidationLoop(
  configPath: string,
  root: string,
  format: GlobalFlags["format"],
  output: OutputWriter,
): Promise<void> {
  let parts: string[];
  try {
    const project = await loadConfig(configPath);
    const graph = synthesize(project);
    parts = graph.project.pipelines.map(
      (p) => `${p.id}: ${p.steps.length} steps`,
    );
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    output.errorLine(
      `validation: could not validate the generated config yet (${reason}) — it resolves once dependencies are installed`,
    );
    return;
  }
  if (format === "json") return;
  output.writeLine(`validation: config loads — ${parts.join(", ")}`);
  const custom = configPath !== join(root, "sverka.config.ts");
  output.writeLine(
    custom
      ? "next: `sverka run --config " +
          configPath +
          "` executes the pipeline locally"
      : "next: `sverka run` executes the pipeline locally",
  );
}

function emitInitResult(
  output: OutputWriter,
  format: GlobalFlags["format"],
  configPath: string,
  template: string,
  start: number,
): void {
  if (format === "json") {
    output.writeLine(
      JSON.stringify({
        command: "init",
        data: { path: configPath, template },
        durationMs: Date.now() - start,
      }),
    );
  } else {
    output.writeLine(`Created ${configPath} (template: ${template})`);
  }
}

/** Resolve the config path relative to root, honoring an explicit --config. */
function resolveConfigPath(root: string, config: string | null): string {
  const defaultPath = "sverka.config.ts";
  const selected = config ?? defaultPath;
  return isAbsolute(selected) ? selected : join(root, selected);
}

/**
 * Create a sverka.config.ts in the root directory.
 */
export async function initCommand(
  args: InitArgs,
  global: GlobalFlags,
  output: OutputWriter,
  start: number,
): Promise<number> {
  const configPath = resolveConfigPath(global.root, global.config);

  // Fail fast if the config already exists and --force is not set before any
  // persistent side effects (e.g. mutating package.json) are applied.
  if (existsSync(configPath) && !args.force) {
    throw new CliError(
      `config already exists: ${configPath} (use --force to overwrite)`,
      "CONFIG_EXISTS",
      ExitCode.UsageError,
    );
  }

  let content: string;
  let template: string;

  const pm = detectPackageManager(global.root);
  if (args.detect) {
    // The scaffold root may not exist yet (e.g. a create-* style target
    // directory) — create it before detection reads from it.
    await mkdir(global.root, { recursive: true });
    output.debug(
      `init: root=${global.root} detect=true force=${Boolean(args.force)}`,
    );
    const detected = await buildDetectedTemplate(global.root);
    if (detected !== null) {
      content = detected;
      template = "detect";
    } else {
      output.debug(
        "init: detection found no checks, falling back to minimal template",
      );
      content = buildMinimalTemplate(pm);
      template = "minimal";
    }
  } else {
    template = args.template ?? "minimal";
    output.debug(
      `init: root=${global.root} template=${template} pm=${pm} force=${Boolean(args.force)}`,
    );
    // Resolve (and validate) the template before the root mkdir so an
    // invalid --template leaves no directory behind.
    content = resolveTemplateContent(template, pm);
    await mkdir(global.root, { recursive: true });
  }

  const declared = await ensureConstructsDependency(global.root);
  if (declared === null) {
    output.errorLine(
      "note: could not resolve @sverka/workflow — the generated config imports it; install it (e.g. bun add -d @sverka/workflow) before running sverka",
    );
  }
  await writeConfig(configPath, content, Boolean(args.force));
  if (declared !== null && shouldAutoInstall(global.root)) {
    installDependencies(global.root, pm, output);
  }
  await ensureGitignoreArtifactDir(global.root, output);
  await emitValidationLoop(configPath, global.root, global.format, output);
  emitInitResult(output, global.format, configPath, template, start);
  return ExitCode.Success;
}
