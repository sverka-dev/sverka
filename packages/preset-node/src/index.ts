import type { Project, Pipeline, ShellStepProps } from "@sverka/workflow";
import { Pipeline as PipelineCtor, ShellStep } from "@sverka/workflow";

export type PackageManager = "npm" | "pnpm" | "yarn" | "bun";

export type NodeCheck = "build" | "typecheck" | "lint" | "test";

/** Canonical order — each check's default edge points at its predecessor. */
export const CANONICAL_CHECKS: readonly NodeCheck[] = [
  "build",
  "typecheck",
  "lint",
  "test",
];

export type StepTweaks = Partial<Omit<ShellStepProps, "command">> & {
  readonly command?: string;
};

export interface NodePipelineOptions {
  /** Package manager prefix for every `run` command. Default: npm. */
  readonly pm?: PackageManager;
  /**
   * Checks to construct, in canonical order. A check absent from the
   * list is never constructed — removal by construction (Spec 58).
   */
  readonly checks?: readonly NodeCheck[];
  /**
   * Per-check prop tweaks, applied at construction — before DSL
   * normalization, so absence and emptiness stay distinct (Spec 58).
   * Merged shallow per prop; dependsOn replaces the canonical edge
   * wholesale when present.
   */
  readonly stepProps?: Partial<Record<NodeCheck, StepTweaks>>;
  /** Pipeline id. Default: "ci". */
  readonly id?: string;
}

function canonicalEdges(
  checks: readonly NodeCheck[],
): ReadonlyMap<NodeCheck, string | undefined> {
  const edges = new Map<NodeCheck, string | undefined>();
  let predecessor: string | undefined;
  for (const check of CANONICAL_CHECKS) {
    if (checks.includes(check)) {
      edges.set(check, predecessor);
      predecessor = check;
    }
  }
  return edges;
}

function stepPropsFor(
  check: NodeCheck,
  pm: PackageManager,
  predecessor: string | undefined,
  tweaks: StepTweaks | undefined,
): ShellStepProps {
  const t = tweaks ?? {};
  const canonicalEdge = predecessor === undefined ? undefined : [predecessor];
  const dependsOn = t.dependsOn ?? canonicalEdge;
  return {
    ...t,
    command: t.command ?? `${pm} run ${check}`,
    ...(dependsOn !== undefined ? { dependsOn } : {}),
  };
}

/**
 * Construct the standard node pipeline into `project` and return it.
 * The consumer keeps authoring into the returned pipeline with the
 * ordinary DSL — composition by addition (Spec 58).
 */
function validateIds(options: NodePipelineOptions): void {
  for (const check of options.checks ?? []) {
    if (!CANONICAL_CHECKS.includes(check)) {
      throw new Error(
        `unknown check '${check}' — canonical checks are: ${CANONICAL_CHECKS.join(", ")}`,
      );
    }
  }
  for (const key of Object.keys(options.stepProps ?? {})) {
    if (!CANONICAL_CHECKS.includes(key as NodeCheck)) {
      throw new Error(
        `unknown stepProps key '${key}' — canonical checks are: ${CANONICAL_CHECKS.join(", ")}`,
      );
    }
  }
}

export function nodePipeline(
  project: Project,
  options: NodePipelineOptions = {},
): Pipeline {
  validateIds(options);
  const pm = options.pm ?? "npm";
  const checks = options.checks ?? CANONICAL_CHECKS;
  const edges = canonicalEdges(checks);
  const pipeline = new PipelineCtor(project, options.id ?? "ci");
  for (const check of CANONICAL_CHECKS) {
    if (!checks.includes(check)) continue;
    const props = stepPropsFor(
      check,
      pm,
      edges.get(check),
      options.stepProps?.[check],
    );
    // Constructors register into the pipeline scope — the registration is
    // the effect, the instance is not used here (the authoring DSL design).
    new ShellStep(pipeline, check, props); // NOSONAR S1848 — construct registration
  }
  return pipeline;
}
