// Native lowering: Definition Graph → GitlabTargetGraph.
// Spec 09 — §18.2, §19.

import type {
  DefinitionGraph,
  PipelineDefinition,
  StepDefinition,
  EntryDefinition,
  OperationDefinition,
  Dependency,
  Trigger,
  Reference,
  Expression,
  ComponentRef,
} from "@sverka/workflow";
import { expandPipelineCalls } from "@sverka/workflow";
import type {
  MatrixSpec,
  MatrixValue,
  StepRef,
  StatusCondition,
  StepStatus,
  Input,
  ServiceContainer,
  EnvironmentSpec,
  CacheSpec,
  ConcurrencySpec,
  InputLiteral,
} from "@sverka/workflow";
import type {
  GitlabTargetGraph,
  GitlabJob,
  GitlabRule,
  GitlabDefault,
  GitlabSpecInput,
  GitlabService,
  GitlabEnvironment,
  GitlabCache,
  GitlabComponentInclude,
  GitlabLocalInclude,
  GitlabTrigger,
  GitlabRelease,
  GitlabPages,
  GitlabWorkflowRule,
} from "./types.js";
import { GitlabTargetError } from "./errors.js";
import { buildJobIdMap } from "../job-ids.js";
import { fuseGroupedJobs } from "./fuse.js";
import { assertUniformGroupReachability } from "../group-hints.js";
import { shellQuoteSingle, wrapStdoutCaptureLine } from "../stdout-capture.js";
import { compilerVersion } from "../internal/version.js";

const DOTENV_REPORT_FILE = "sverka.env";

/**
 * Spec 54 — stage hosting `<step>__apply` jobs. Scoped CI/CD variables
 * (SVERKA_APPLY_TOKEN) bind to the `sverka-apply` environment so write
 * tokens never reach the (read-only) agent jobs.
 */
export const SVERKA_APPLY_STAGE = "sverka-apply";
export const SVERKA_APPLY_ENVIRONMENT = "sverka-apply";
/**
 * Environment name emitted on agent jobs so operators can scope the
 * SVERKA_AGENT_*_KEY masked CI/CD variables to it — environment-scoped
 * variables only reach jobs declaring that environment, keeping agent API
 * keys out of unrelated generated jobs.
 */
export const SVERKA_AGENT_ENVIRONMENT = "sverka-agent";

/** Artifact the agent job writes and the apply job consumes. */
export const SVERKA_WRITES_FILE = "sverka-writes.json";
export const SVERKA_AGENT_RESULT_FILE = "agent-result.json";

/** sverka invocation emitted into generated jobs (version-pinned). */
function sverkaCli(subcommand: string): string {
  return `npx -y sverka@${compilerVersion()} ${subcommand}`;
}

/**
 * Lower a Definition Graph to a GitlabTargetGraph.
 * One GitLab job per reachable Step. Stages derived from dependency depth.
 * F-31: pipeline-call steps are inlined as namespaced jobs (v1; include:
 * file-reuse deferred).
 */
export function lowerGitlab(graph: DefinitionGraph): GitlabTargetGraph {
  if (graph.project.pipelines.length === 0) {
    throw new GitlabTargetError("graph has no pipelines", "INVALID_GRAPH");
  }

  // Multi-pipeline: lower each root pipeline (has entries), inlining call steps.
  // Single-pipeline: original behavior (with call expansion if present).
  const rootPipelines = graph.project.pipelines.filter(
    (p) => p.entries.length > 0,
  );
  if (rootPipelines.length === 0) {
    throw new GitlabTargetError(
      "graph has no root pipelines (with entries)",
      "INVALID_GRAPH",
    );
  }

  // For v1, lower the first root pipeline (single .gitlab-ci.yml).
  // Multi-root GitLab is a follow-up. Report dropped roots via console warning.
  if (rootPipelines.length > 1) {
    const dropped = rootPipelines.slice(1).map((p) => p.id);
    console.warn(
      `GitLab lowering: dropping ${dropped.length} additional root pipeline(s): ${dropped.join(", ")}. Multi-root GitLab support is not yet implemented.`,
    );
  }
  const pipeline = rootPipelines[0]!;
  const reachableSteps = filterReachableSteps(pipeline);
  // Expand pipeline-call steps into inline namespaced jobs.
  // Pipeline-call expansion removes call steps — validate their group
  // hints first, or a grouped call would silently compile as separate
  // jobs instead of failing loud.
  const hintCounts = new Map<string, number>();
  for (const step of reachableSteps) {
    if (step.job !== undefined) {
      hintCounts.set(step.job, (hintCounts.get(step.job) ?? 0) + 1);
    }
  }
  for (const step of reachableSteps) {
    if (
      step.job !== undefined &&
      (hintCounts.get(step.job) ?? 0) > 1 &&
      (step.call !== undefined ||
        step.childPipeline !== undefined ||
        step.downstream !== undefined)
    ) {
      throw new GitlabTargetError(
        `step '${step.id}' in job group '${step.job}' is a pipeline call — a trigger job cannot share a job with script steps; split the group`,
        "LOWER_FAILED",
      );
    }
  }
  // Reachability validation runs in the original step universe: entries
  // and their closures are defined over pre-expansion steps. Callee-internal
  // groups need no validation here — expansion namespaces their job hints
  // per call path, so their members share the call step's reachability
  // uniformly by construction.
  // Component steps never become jobs — they lower to include entries —
  // so their hints cannot form a fusion group and must not participate
  // in reachability validation.
  assertUniformGroupReachability(
    pipeline.entries,
    pipeline,
    reachableSteps.filter((s) => s.component === undefined),
    (message) => {
      throw new GitlabTargetError(message, "LOWER_FAILED");
    },
  );
  const expandedSteps = expandPipelineCalls(graph, reachableSteps);

  // Collect component includes (F-32). Component steps become include entries,
  // not jobs. Filter them out of the job-producing step list.
  const includes: GitlabComponentInclude[] = [];
  const stepsForJobs = expandedSteps.filter((step) => {
    if (step.component) {
      includes.push(lowerComponentInclude(step.component));
      return false;
    }
    return true;
  });

  const jobIdMap = buildJobIdMap(stepsForJobs);

  // Compute stages from topological levels.
  const { stageMap, stages: baseStages } = computeStages(
    stepsForJobs,
    jobIdMap,
  );

  // Derive per-job rules from the entries whose closure reaches that job.
  const jobRulesMap = buildJobRulesMap(pipeline, stepsForJobs, jobIdMap);

  // Spec 54 — comment-trigger mentions reaching each job (annotation +
  // defense-in-depth re-check inside the sandboxed agent job).
  const jobMentionMap = buildJobMentionMap(pipeline, stepsForJobs, jobIdMap);

  const jobs = fuseGroupedJobs(
    lowerSteps(stepsForJobs, jobIdMap, stageMap, jobRulesMap, jobMentionMap),
    stepsForJobs,
    jobIdMap,
    {
      beforeScript: pipeline.defaults?.beforeScript,
      afterScript: pipeline.defaults?.afterScript,
    },
  );

  // Spec 54 — append the protected apply stage when any __apply job exists.
  const hasApplyJobs = jobs.some((j) => j.stage === SVERKA_APPLY_STAGE);
  const stages = hasApplyJobs
    ? [
        ...baseStages.filter((s) => s !== SVERKA_APPLY_STAGE),
        SVERKA_APPLY_STAGE,
      ]
    : baseStages;

  // F-42: lower pipeline rules to workflow rules.
  const workflowRules = lowerWorkflowRules(pipeline);

  // F-44: lower pipeline includes to local includes.
  const localIncludes = lowerLocalIncludes(pipeline);

  // Apply pipeline-level concurrency to all jobs as resource_group.
  if (pipeline.concurrency !== undefined) {
    const group = pipeline.concurrency.group;
    for (const job of jobs) {
      if (job.resourceGroup === undefined) {
        (job as { resourceGroup?: string }).resourceGroup = group;
      }
    }
  }

  // Emit workflow:auto_cancel when any reachable step is interruptible.
  const autoCancel = jobs.some((job) => job.interruptible === true);

  return {
    name: pipeline.id,
    stages,
    jobs,
    variables: collectVariables(pipeline),
    annotations: collectSverkaAnnotations(pipeline),
    ...(autoCancel ? { autoCancel: true } : {}),
    ...(pipeline.defaults !== undefined
      ? { default: lowerDefault(pipeline.defaults) }
      : {}),
    ...(Object.keys(pipeline.inputs).length > 0
      ? { specInputs: lowerSpecInputs(pipeline.inputs) }
      : {}),
    includes,
    ...(localIncludes.length > 0 ? { localIncludes } : {}),
    ...(workflowRules.length > 0 ? { workflowRules } : {}),
  };
}

/**
 * Lower pipeline inputs to GitLab spec:inputs.
 * choice type → type: string with options.
 */
function lowerSpecInputs(
  inputs: Readonly<Record<string, Input>>,
): Readonly<Record<string, GitlabSpecInput>> {
  const result: Record<string, GitlabSpecInput> = {};
  for (const [name, input] of Object.entries(inputs)) {
    result[name] = {
      type: input.type === "choice" ? "string" : input.type,
      ...(input.description !== undefined
        ? { description: input.description }
        : {}),
      // Omit defaults for secret inputs — they must not appear in the YAML.
      ...(input.default !== undefined && !input.secret
        ? { default: input.default }
        : {}),
      ...(input.options !== undefined ? { options: input.options } : {}),
      // GitLab spec:inputs uses `regex`, not `pattern`.
      ...(input.pattern !== undefined ? { regex: input.pattern } : {}),
    };
  }
  return result;
}

/**
 * Lower pipeline defaults to GitLab default keyword.
 * shell/workdir are not supported by GitLab and are dropped.
 */
function lowerDefault(defaults: {
  beforeScript?: readonly string[];
  afterScript?: readonly string[];
  timeout?: number;
  retry?: { max: number; exitCodes?: readonly number[] };
  interruptible?: boolean;
}): GitlabDefault {
  return {
    ...(defaults.beforeScript !== undefined
      ? { beforeScript: defaults.beforeScript }
      : {}),
    ...(defaults.afterScript !== undefined
      ? { afterScript: defaults.afterScript }
      : {}),
    ...(defaults.timeout !== undefined
      ? { timeout: `${Math.ceil(defaults.timeout / 60000)}m` }
      : {}),
    ...(defaults.retry !== undefined ? { retry: defaults.retry } : {}),
    ...(defaults.interruptible !== undefined
      ? { interruptible: defaults.interruptible }
      : {}),
  };
}

/**
 * Lower pipeline-level includes to GitLab local include directives.
 * F-44: includes → include: - local: <path>
 */
function lowerLocalIncludes(
  pipeline: PipelineDefinition,
): readonly GitlabLocalInclude[] {
  if (!pipeline.includes || pipeline.includes.length === 0) return [];
  return pipeline.includes.map((inc) => ({
    local: inc.path,
    ...(inc.inputs ? { inputs: { ...inc.inputs } } : {}),
  }));
}

/**
 * Lower pipeline-level rules to GitLab workflow:rules.
 * F-42: direct 1:1 mapping since GitLab has native support.
 */
function lowerWorkflowRules(
  pipeline: PipelineDefinition,
): readonly GitlabWorkflowRule[] {
  if (!pipeline.rules || pipeline.rules.length === 0) return [];
  return pipeline.rules.map((rule) => ({
    ...(rule.if ? { if: rule.if } : {}),
    ...(rule.changes ? { changes: [...rule.changes] } : {}),
    ...(rule.exists ? { exists: [...rule.exists] } : {}),
    ...(rule.variables ? { variables: { ...rule.variables } } : {}),
    ...(rule.when ? { when: rule.when } : {}),
  }));
}

/**
 * Lower a ComponentRef to a GitLab CI/CD component include entry.
 */
function lowerComponentInclude(ref: ComponentRef): GitlabComponentInclude {
  const inputs: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(ref.inputs)) {
    if (
      typeof value === "object" &&
      value !== null &&
      !Array.isArray(value) &&
      "kind" in value
    ) {
      // Reference bindings — GitLab uses variable interpolation.
      const r = value as Reference;
      if (r.kind === "step") {
        inputs[name] =
          `$CI_JOB_${r.step.replace(/-/g, "_").toUpperCase()}_OUTPUT_${r.output}`;
      } else if (r.kind === "context") {
        inputs[name] = `$${r.field.toUpperCase()}`;
      }
    } else {
      inputs[name] = value;
    }
  }
  return {
    component: `${ref.name}@${ref.version}`,
    inputs,
  };
}

/**
 * Return the ids of all producer steps referenced by a step, including
 * explicit dependencies and artifact imports.
 */
function producerIds(step: StepDefinition): readonly string[] {
  const ids: string[] = [];
  for (const dep of step.dependencies) {
    ids.push(dep.producer);
  }
  for (const op of step.operations) {
    if (op.kind === "importArtifact") {
      ids.push(op.from);
    }
  }
  return ids;
}

/**
 * Compute the set of step IDs reachable from the given roots.
 * Throws INVALID_GRAPH for unknown roots or producers.
 */
function reachableStepIds(
  roots: readonly string[],
  pipeline: PipelineDefinition,
): Set<string> {
  const byId = new Map(pipeline.steps.map((step) => [step.id, step]));
  const reachable = new Set<string>();
  const queue: string[] = [];

  for (const root of roots) {
    if (!byId.has(root)) {
      throw new GitlabTargetError(
        `entry references unknown root step '${root}'`,
        "INVALID_GRAPH",
      );
    }
    if (!reachable.has(root)) {
      reachable.add(root);
      queue.push(root);
    }
  }

  let head = 0;
  while (head < queue.length) {
    const id = queue[head]!;
    head++;
    const step = byId.get(id);
    if (!step) continue;

    for (const producer of producerIds(step)) {
      if (!byId.has(producer)) {
        throw new GitlabTargetError(
          `step '${step.id}' references unknown producer '${producer}'`,
          "INVALID_GRAPH",
        );
      }
      if (!reachable.has(producer)) {
        reachable.add(producer);
        queue.push(producer);
      }
    }
  }

  return reachable;
}

/**
 * Return the steps reachable from any entry root by following dependencies
 * and artifact imports.
 */
function filterReachableSteps(
  pipeline: PipelineDefinition,
): readonly StepDefinition[] {
  if (pipeline.steps.length === 0) {
    for (const entry of pipeline.entries) {
      if (entry.roots.length > 0) {
        throw new GitlabTargetError(
          `entry '${entry.id}' references root steps but pipeline has no steps`,
          "INVALID_GRAPH",
        );
      }
    }
    return [];
  }

  const allRoots = pipeline.entries.flatMap((entry) => [...entry.roots]);
  const reachable = reachableStepIds(allRoots, pipeline);
  return pipeline.steps.filter((step) => reachable.has(step.id));
}

/**
 * Build a map from each job ID to the rules of entries that reach that job.
 */
function buildJobRulesMap(
  pipeline: PipelineDefinition,
  reachableSteps: readonly StepDefinition[],
  jobIdMap: ReadonlyMap<string, string>,
): ReadonlyMap<string, readonly GitlabRule[]> {
  const map = new Map<string, readonly GitlabRule[]>();
  const entryReachable = new Map<string, Set<string>>();

  for (const entry of pipeline.entries) {
    entryReachable.set(entry.id, reachableStepIds(entry.roots, pipeline));
  }

  for (const step of reachableSteps) {
    const rules: GitlabRule[] = [];
    for (const entry of pipeline.entries) {
      if (entryReachable.get(entry.id)?.has(step.id)) {
        rules.push(...lowerTriggers([entry]));
      }
    }
    const jobId = jobIdMap.get(step.id)!;
    map.set(jobId, rules);
  }

  return map;
}

/**
 * Spec 54 — map each job to every distinct comment-trigger mention
 * carried by entries reaching it. The mentions are re-checked inside the
 * job sandbox (SVERKA_MENTION) as defense-in-depth on top of the rules
 * filter. Several comment entries with different mentions can reach one
 * job — all are emitted so the in-job re-check accepts whichever entry
 * fired.
 */
function buildJobMentionMap(
  pipeline: PipelineDefinition,
  reachableSteps: readonly StepDefinition[],
  jobIdMap: ReadonlyMap<string, string>,
): ReadonlyMap<string, readonly string[]> {
  const map = new Map<string, string[]>();
  const entryReachable = new Map(
    pipeline.entries.map((e) => [e.id, reachableStepIds(e.roots, pipeline)]),
  );
  for (const step of reachableSteps) {
    const jobId = jobIdMap.get(step.id)!;
    for (const entry of pipeline.entries) {
      const t = entry.trigger;
      if (t.kind !== "comment" || t.mention === undefined) continue;
      if (entryReachable.get(entry.id)?.has(step.id)) {
        const list = map.get(jobId) ?? [];
        if (!list.includes(t.mention)) list.push(t.mention);
        map.set(jobId, list);
      }
    }
  }
  return map;
}

/**
 * Spec 54 — top-of-file annotations documenting the sverka contract a
 * GitLab operator must wire up: webhook → pipeline-trigger variables for
 * comment/issue entries, and schedule-description naming for schedule
 * entries. Emitted as `#` comment lines by the emitter.
 */
function collectSverkaAnnotations(
  pipeline: PipelineDefinition,
): readonly string[] {
  const lines: string[] = [];
  const eventEntries = pipeline.entries.filter(
    (e) => e.trigger.kind === "comment" || e.trigger.kind === "issue",
  );
  if (eventEntries.length > 0) {
    lines.push(
      "sverka:webhook: comment/issue events reach this pipeline via a GitLab",
      "  webhook → CI/CD trigger token (POST /projects/:id/trigger/pipeline).",
      "  Required trigger variables: SVERKA_EVENT=comment|issue, plus",
      "  COMMENT_BODY, SVERKA_COMMENT_ON, MR_IID, ISSUE_IID,",
      "  SVERKA_ISSUE_ACTION, SVERKA_ISSUE_LABELS as applicable.",
      "  See engdocs/user/gitlab/webhook-setup.md.",
    );
  }
  const scheduleEntries = pipeline.entries.filter(
    (e) => e.trigger.kind === "schedule",
  );
  for (const entry of scheduleEntries) {
    const t = entry.trigger as Extract<Trigger, { kind: "schedule" }>;
    const tz = t.timezone ? ` timezone "${t.timezone}"` : "";
    lines.push(
      `sverka:schedule: create a pipeline schedule (CI/CD → Schedules) with`,
      `  cron "${t.cron}"${tz} and`,
      `  description "${entryName(entry.id)}" — the description is the`,
      `  link between the schedule and this entry's rules.`,
    );
  }
  if (
    pipeline.steps.some((s) => s.operations.some((o) => o.kind === "agent"))
  ) {
    lines.push(
      "sverka:agent: agent jobs declare the 'sverka-agent' environment.",
      "  Scope the masked SVERKA_AGENT_*_KEY CI/CD variables to that",
      "  environment so unrelated jobs never receive the API key.",
    );
  }
  if (hasAgentWriteStep(pipeline)) {
    lines.push(
      "sverka:apply: <step>__apply jobs run in the protected",
      "  'sverka-apply' stage/environment. Scope the masked CI/CD variable",
      "  SVERKA_APPLY_TOKEN to the 'sverka-apply' environment so agent",
      "  jobs never receive a write-capable token.",
    );
  }
  return lines;
}

function hasAgentWriteStep(pipeline: PipelineDefinition): boolean {
  return pipeline.steps.some(
    (s) =>
      (s.permissions?.write?.length ?? 0) > 0 &&
      s.operations.some((op) => op.kind === "agent"),
  );
}

/** Bare entry name (last path segment) — what a user types as a schedule description. */
function entryName(entryId: string): string {
  return entryId.split("/").pop() ?? entryId;
}

interface StageResult {
  readonly stageMap: ReadonlyMap<string, string>;
  readonly stages: readonly string[];
}

/**
 * Compute stages by topological level.
 * Level 0 → "build", Level N → "stage-N".
 * Returns stages in dependency order (build first, then stage-1, etc.).
 * Throws when a dependency cycle is detected.
 */
function computeStages(
  steps: readonly StepDefinition[],
  jobIdMap: Map<string, string>,
): StageResult {
  const depsByJob = buildDepsByJob(steps, jobIdMap);
  const levels = computeAllLevels(steps, jobIdMap, depsByJob);
  return deriveStageResult(levels);
}

function buildDepsByJob(
  steps: readonly StepDefinition[],
  jobIdMap: Map<string, string>,
): Map<string, string[]> {
  // Build dependency graph using job IDs.
  const depsByJob = new Map<string, string[]>();
  for (const step of steps) {
    const jobId = jobIdMap.get(step.id) ?? step.id;
    // Group members share a job id: accumulate the union of external
    // dependencies. Self-references are intra-group ordering edges, not
    // job-level dependencies — including them would cycle computeLevel.
    const deps = producerIds(step)
      .map((id) => jobIdMap.get(id) ?? id)
      .filter((id) => id !== jobId);
    const existing = depsByJob.get(jobId) ?? [];
    depsByJob.set(jobId, [...new Set([...existing, ...deps])]);
  }
  return depsByJob;
}

function computeAllLevels(
  steps: readonly StepDefinition[],
  jobIdMap: Map<string, string>,
  depsByJob: Map<string, string[]>,
): Map<string, number> {
  const levels = new Map<string, number>();
  // Compute levels iteratively.
  for (const step of steps) {
    const jobId = jobIdMap.get(step.id) ?? step.id;
    const level = computeLevel(jobId, depsByJob, levels, new Set());
    levels.set(jobId, level);
  }
  return levels;
}

function stageNameForLevel(level: number): string {
  return level === 0 ? "build" : `stage-${level}`;
}

function deriveStageResult(levels: Map<string, number>): StageResult {
  // Derive ordered stage list from used levels.
  const maxLevel = Math.max(0, ...levels.values());
  const usedLevels = new Set(levels.values());
  const stages: string[] = [];
  for (let level = 0; level <= maxLevel; level++) {
    if (usedLevels.has(level)) {
      stages.push(stageNameForLevel(level));
    }
  }
  // Map job IDs to stage names.
  const stageMap = new Map<string, string>();
  for (const [jobId, level] of levels) {
    stageMap.set(jobId, stageNameForLevel(level));
  }
  return { stageMap, stages };
}

function computeLevel(
  jobId: string,
  depsByJob: Map<string, string[]>,
  levels: Map<string, number>,
  visiting: Set<string>,
): number {
  if (levels.has(jobId)) return levels.get(jobId)!;
  if (visiting.has(jobId)) {
    throw new GitlabTargetError(
      `dependency cycle detected involving job '${jobId}'`,
      "LOWER_FAILED",
    );
  }
  visiting.add(jobId);

  const deps = depsByJob.get(jobId) ?? [];
  if (deps.length === 0) {
    visiting.delete(jobId);
    return 0;
  }

  let maxDepLevel = 0;
  for (const dep of deps) {
    const depLevel = computeLevel(dep, depsByJob, levels, visiting);
    maxDepLevel = Math.max(maxDepLevel, depLevel);
  }

  visiting.delete(jobId);
  return maxDepLevel + 1;
}

/**
 * Map Sverka triggers to GitLab rules.
 * Branch filters are preserved in the generated `if` expressions.
 */
function lowerTriggers(
  entries: readonly EntryDefinition[],
): readonly GitlabRule[] {
  const rules: GitlabRule[] = [];

  for (const entry of entries) {
    const t = entry.trigger;
    switch (t.kind) {
      case "push":
        rules.push(
          buildFilterRule('$CI_PIPELINE_SOURCE == "push"', t.filter, false),
        );
        break;
      case "changeRequest":
        // For MR triggers, $CI_COMMIT_BRANCH is not populated.
        // Use $CI_MERGE_REQUEST_TARGET_BRANCH_NAME for branch filters.
        rules.push(
          buildFilterRule(
            '$CI_PIPELINE_SOURCE == "merge_request_event"',
            t.filter,
            true,
          ),
        );
        break;
      case "manual":
        rules.push({ if: '$CI_PIPELINE_SOURCE == "web"' });
        break;
      case "schedule":
        rules.push(lowerScheduleRule(entry));
        break;
      case "comment":
        rules.push(lowerCommentRule(t));
        break;
      case "issue":
        rules.push(lowerIssueRule(t));
        break;
      default:
        throw new GitlabTargetError(
          `unsupported trigger kind: ${JSON.stringify((t as Trigger).kind)}`,
          "UNSUPPORTED_TRIGGER",
        );
    }
  }

  return rules;
}

/**
 * Spec 54 — comment/issue events are delivered to GitLab pipelines through
 * the sverka webhook contract: a project webhook (note/issue events) POSTs
 * to the pipeline-trigger endpoint, setting SVERKA_EVENT and the filter
 * variables the generated rules match on. The pipeline source is `trigger`
 * (trigger API) or `web` (manual "Run pipeline" with the same variables).
 */
const EVENT_SOURCE_CONDITION =
  '($CI_PIPELINE_SOURCE == "trigger" || $CI_PIPELINE_SOURCE == "web")';

/** GitLab noteable_type values for `comment().on`. */
const GITLAB_NOTEABLE_TYPE: Readonly<Record<string, string>> = {
  mergeRequest: "merge_request",
  issue: "issue",
  commit: "commit",
};

function lowerCommentRule(
  t: Extract<Trigger, { kind: "comment" }>,
): GitlabRule {
  const conditions = [EVENT_SOURCE_CONDITION, '$SVERKA_EVENT == "comment"'];
  if (t.on !== undefined) {
    conditions.push(
      `$SVERKA_COMMENT_ON == ${quoteJsonString(GITLAB_NOTEABLE_TYPE[t.on]!)}`,
    );
  }
  if (t.mention !== undefined) {
    conditions.push(`$COMMENT_BODY =~ /${escapeGitlabRegex(t.mention)}/`);
  }
  return { if: conditions.join(" && ") };
}

function lowerIssueRule(t: Extract<Trigger, { kind: "issue" }>): GitlabRule {
  const conditions = [EVENT_SOURCE_CONDITION, '$SVERKA_EVENT == "issue"'];
  if (t.action !== undefined) {
    conditions.push(`$SVERKA_ISSUE_ACTION == ${quoteJsonString(t.action)}`);
  }
  for (const label of t.labels ?? []) {
    conditions.push(
      `$SVERKA_ISSUE_LABELS =~ /(^|,)${escapeGitlabRegex(label)}(,|$)/`,
    );
  }
  return { if: conditions.join(" && ") };
}

/**
 * Spec 54 — GitLab owns schedule existence (CI/CD → Schedules); the link
 * between a configured schedule and an entry is the schedule's
 * *description*, which must equal the entry name. `CI_SCHEDULE_NAME` does
 * not exist as a predefined variable — the description guard is the only
 * stable identifier.
 */
function lowerScheduleRule(entry: EntryDefinition): GitlabRule {
  return {
    if: `$CI_PIPELINE_SOURCE == "schedule" && $CI_PIPELINE_SCHEDULE_DESCRIPTION == ${quoteJsonString(entryName(entry.id))}`,
  };
}

/** Escape a string for embedding inside a GitLab `/regex/` rules matcher. */
function escapeGitlabRegex(value: string): string {
  // GitLab rule regexes (RE2) reject a bare `@` — a literal at-sign must be
  // written \x40.
  // nosemgrep — the compiler runs on Node, replaceAll/browser-compat is moot
  return value
    .replaceAll(/[.*+?^${}()|[\]\\/]/g, String.raw`\$&`)
    .replaceAll("@", String.raw`\x40`);
}

/**
 * Build a GitLab rule from a source condition and a trigger filter.
 * For push triggers: branches → $CI_COMMIT_BRANCH, tags → $CI_COMMIT_TAG
 * For MR triggers: branches → $CI_MERGE_REQUEST_TARGET_BRANCH_NAME (target branch)
 * Paths → changes: [paths] on the rule
 */
function buildFilterRule(
  sourceCondition: string,
  filter:
    | {
        readonly branches?: readonly string[];
        readonly tags?: readonly string[];
        readonly paths?: readonly string[];
      }
    | undefined,
  isMergeRequest: boolean,
): GitlabRule {
  // Source condition (push/MR/web) is always required.
  const conditions: string[] = [sourceCondition];

  // Branch and tag filters are OR'd: a push to a matching branch OR a matching tag.
  // For MR triggers, only branch (target) filters apply; tags are not relevant.
  const refConditions: string[] = [];
  if (filter?.branches && filter.branches.length > 0) {
    const branchRef = isMergeRequest
      ? "$CI_MERGE_REQUEST_TARGET_BRANCH_NAME"
      : "$CI_COMMIT_BRANCH";
    refConditions.push(buildRefCondition(branchRef, filter.branches));
  }
  if (filter?.tags && filter.tags.length > 0 && !isMergeRequest) {
    refConditions.push(buildRefCondition("$CI_COMMIT_TAG", filter.tags));
  }
  if (refConditions.length === 1) {
    conditions.push(refConditions[0]!);
  } else if (refConditions.length > 1) {
    conditions.push(`(${refConditions.join(" || ")})`);
  }

  const rule: GitlabRule = { if: conditions.join(" && ") };
  if (filter?.paths && filter.paths.length > 0) {
    return { ...rule, changes: [...filter.paths] };
  }
  return rule;
}

function buildRefCondition(ref: string, values: readonly string[]): string {
  if (values.length === 1) {
    return `${ref} == ${quoteJsonString(values[0]!)}`;
  }
  const parts = values.map((v) => `${ref} == ${quoteJsonString(v)}`);
  return `(${parts.join(" || ")})`;
}

/**
 * Lower steps to GitLab jobs.
 * Spec 54: an agent step declaring `permissions.write` additionally
 * produces a `<step>__apply` job in the protected `sverka-apply` stage.
 */
function lowerSteps(
  steps: readonly StepDefinition[],
  jobIdMap: Map<string, string>,
  stageMap: ReadonlyMap<string, string>,
  rulesMap: ReadonlyMap<string, readonly GitlabRule[]>,
  mentionMap: ReadonlyMap<string, readonly string[]>,
): readonly GitlabJob[] {
  const usedJobIds = new Set<string>(jobIdMap.values());
  return steps.flatMap((step) => {
    const job = lowerStepDispatch(
      step,
      jobIdMap,
      stageMap,
      rulesMap,
      mentionMap,
    );
    const applyJob = buildApplyJob(step, job, usedJobIds);
    if (applyJob !== undefined) usedJobIds.add(applyJob.id);
    return applyJob !== undefined ? [job, applyJob] : [job];
  });
}

function lowerStepDispatch(
  step: StepDefinition,
  jobIdMap: Map<string, string>,
  stageMap: ReadonlyMap<string, string>,
  rulesMap: ReadonlyMap<string, readonly GitlabRule[]>,
  mentionMap: ReadonlyMap<string, readonly string[]>,
): GitlabJob {
  if (step.childPipeline) {
    return lowerChildPipelineStep(step, jobIdMap, stageMap, rulesMap);
  }
  if (step.downstream) {
    return lowerDownstreamStep(step, jobIdMap, stageMap, rulesMap);
  }
  return lowerStep(step, jobIdMap, stageMap, rulesMap, mentionMap);
}

/**
 * Spec 54 — safe-outputs apply job (GitLab): runs `sverka apply` against
 * the `sverka-writes.json` artifact produced by the agent job. Lives in
 * the protected `sverka-apply` stage + environment so the write-scoped
 * SVERKA_APPLY_TOKEN (environment-scoped masked variable) is only ever
 * injected here — never into the agent job.
 *
 * Only agent steps get the split: their output is untrusted model output
 * validated against `WriteDeclaration[]` before any API call. Non-agent
 * steps keep the Spec 25 `SV_WRITE_*` annotation behaviour.
 */
function buildApplyJob(
  step: StepDefinition,
  agentJob: GitlabJob,
  usedJobIds: ReadonlySet<string>,
): GitlabJob | undefined {
  const writes = step.permissions?.write;
  if (writes === undefined || writes.length === 0) return undefined;
  if (!step.operations.some((op) => op.kind === "agent")) return undefined;
  // A matrix agent step expands into parallel jobs that all upload
  // `sverka-writes.json` under the same artifact name — same-named
  // artifacts overwrite each other on download, so one apply job would
  // process only one leg's writes. Per-leg apply jobs cannot `needs` a
  // specific matrix leg, so reject the combination.
  if (step.matrix !== undefined) {
    throw new GitlabTargetError(
      `step '${step.id}' combines matrix with agent writes — matrix legs share the sverka-writes.json artifact name and a single apply job cannot disambiguate them`,
      "LOWER_FAILED",
    );
  }
  // The generated `<step>__apply` id can collide with a user step id —
  // suffix it until unique so one job never overwrites the other.
  let applyId = `${agentJob.id}__apply`;
  let collision = 1;
  while (usedJobIds.has(applyId)) {
    applyId = `${agentJob.id}__apply${collision}`;
    collision++;
  }
  return {
    id: applyId,
    stage: SVERKA_APPLY_STAGE,
    needs: [agentJob.id],
    // The write-declaration policy is bound into the script line, not a job
    // `variables:` entry — trigger-supplied pipeline variables take
    // precedence over job variables, so an env var here would let a webhook
    // caller replace the policy the artifact is validated against.
    script: [
      `SVERKA_WRITE_DECLARATIONS=${shellQuoteSingle(JSON.stringify(writes))} ${sverkaCli("apply --provider gitlab")}`,
    ],
    // Inherit the agent job's image and runner tags — tagged-only runners
    // never pick up untagged jobs, and the apply script needs the same
    // toolchain (npx) the agent job runs on.
    ...(agentJob.image !== undefined ? { image: agentJob.image } : {}),
    ...(agentJob.tags !== undefined ? { tags: [...agentJob.tags] } : {}),
    ...(agentJob.rules !== undefined && agentJob.rules.length > 0
      ? { rules: [...agentJob.rules] }
      : {}),
    environment: { name: SVERKA_APPLY_ENVIRONMENT },
  };
}

/**
 * Lower a child pipeline step to a GitLab trigger job.
 * F-33: childPipeline → trigger: include: [{ artifact: <path>, job: <generator> }]
 */
function lowerChildPipelineStep(
  step: StepDefinition,
  jobIdMap: Map<string, string>,
  stageMap: ReadonlyMap<string, string>,
  rulesMap: ReadonlyMap<string, readonly GitlabRule[]>,
): GitlabJob {
  const jobId = jobIdMap.get(step.id) ?? step.id;
  const stage = stageMap.get(jobId) ?? "build";
  const rules = rulesMap.get(jobId) ?? [];
  const needs = step.dependencies
    .filter((d) => d.kind === "control")
    .map((d) => jobIdMap.get(d.producer) ?? d.producer);
  const cp = step.childPipeline!;
  const generatorJobId =
    jobIdMap.get(
      `${step.id.split("/").slice(0, -1).join("/")}/${cp.generator}`,
    ) ?? cp.generator;
  const trigger: GitlabTrigger = {
    include: [{ artifact: cp.artifact, job: generatorJobId }],
  };
  return {
    id: jobId,
    stage,
    needs,
    script: [],
    ...(rules.length > 0 ? { rules } : {}),
    trigger,
  };
}

/**
 * Lower a downstream step to a GitLab multi-project trigger job.
 * F-34: downstream → trigger: project: <project>, branch: <branch>, strategy: depend
 */
function lowerDownstreamStep(
  step: StepDefinition,
  jobIdMap: Map<string, string>,
  stageMap: ReadonlyMap<string, string>,
  rulesMap: ReadonlyMap<string, readonly GitlabRule[]>,
): GitlabJob {
  const jobId = jobIdMap.get(step.id) ?? step.id;
  const stage = stageMap.get(jobId) ?? "build";
  const rules = rulesMap.get(jobId) ?? [];
  const needs = step.dependencies
    .filter((d) => d.kind === "control")
    .map((d) => jobIdMap.get(d.producer) ?? d.producer);
  const ds = step.downstream!;
  const trigger: GitlabTrigger = {
    project: ds.project,
    ...(ds.branch ? { branch: ds.branch } : {}),
    strategy: "depend",
  };
  // Inputs become variables on the trigger job.
  const variables = lowerDownstreamVariables(ds.inputs);
  return {
    id: jobId,
    stage,
    needs,
    script: [],
    ...(rules.length > 0 ? { rules } : {}),
    trigger,
    ...(Object.keys(variables).length > 0 ? { variables } : {}),
  };
}

/**
 * Lower downstream step inputs to GitLab trigger variables.
 */
function lowerDownstreamVariables(
  inputs: Readonly<Record<string, Reference | InputLiteral>> | undefined,
): Record<string, string> {
  const variables: Record<string, string> = {};
  if (!inputs) return variables;
  for (const [name, value] of Object.entries(inputs)) {
    variables[name] = lowerReferenceOrLiteral(value);
  }
  return variables;
}

/**
 * Lower a reference binding or literal value to a GitLab variable string.
 * Reference bindings use GitLab variable interpolation; literals are stringified.
 */
function lowerReferenceOrLiteral(value: Reference | InputLiteral): string {
  if (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    "kind" in value
  ) {
    const r = value as Reference;
    if (r.kind === "step") {
      return `$CI_JOB_${r.step.replace(/-/g, "_").toUpperCase()}_OUTPUT_${r.output}`;
    }
    if (r.kind === "context") {
      return `$${r.field.toUpperCase()}`;
    }
  }
  return String(value);
}

/**
 * Lower a single Step to a GitLab job.
 */
function lowerStep(
  step: StepDefinition,
  jobIdMap: Map<string, string>,
  stageMap: ReadonlyMap<string, string>,
  rulesMap: ReadonlyMap<string, readonly GitlabRule[]>,
  mentionMap: ReadonlyMap<string, readonly string[]>,
): GitlabJob {
  const jobId = jobIdMap.get(step.id) ?? step.id;
  const stage = stageMap.get(jobId) ?? "build";
  const triggerRules = rulesMap.get(jobId) ?? [];
  const mergedRules = mergeRules(triggerRules, step.rules);
  const isAgentStep = step.operations.some((op) => op.kind === "agent");
  // The apply environment is reserved for generated apply jobs — an agent
  // step declaring it would receive the write-scoped SVERKA_APPLY_TOKEN
  // directly, bypassing the validated apply channel.
  if (isAgentStep && step.environment?.name === SVERKA_APPLY_ENVIRONMENT) {
    throw new GitlabTargetError(
      `step '${step.id}' declares environment '${SVERKA_APPLY_ENVIRONMENT}' — that environment is reserved for generated apply jobs; agent jobs run under '${SVERKA_AGENT_ENVIRONMENT}'`,
      "LOWER_FAILED",
    );
  }
  const {
    script,
    artifacts,
    needs: importNeeds,
    variables,
    release,
    pages,
  } = lowerOperations(step, jobId, jobIdMap, mentionMap.get(jobId));

  const needs = mergeNeeds(step, jobIdMap, importNeeds);

  if (script.length === 0) {
    script.push("echo 'no operations'");
  }

  const { image, variables: jobVariables } = lowerRuntime(step, variables);
  const rules = applyStepCondition(mergedRules, step, jobIdMap);
  const writeVariables = lowerWriteVariables(step);

  return {
    id: jobId,
    stage,
    needs,
    script,
    ...buildJobFields({
      image,
      artifacts,
      variables: { ...jobVariables, ...writeVariables },
      rules,
      timeout: step.timeout,
      interruptible: step.interruptible,
      runner: step.runner,
      identity: step.identity,
      services: step.services,
      // Agent jobs declare the sverka-agent environment unless the step
      // already has one — it gives operators a scope for the masked
      // SVERKA_AGENT_*_KEY variables so the key never reaches other jobs.
      environment:
        step.environment ??
        (isAgentStep ? { name: SVERKA_AGENT_ENVIRONMENT } : undefined),
      cache: step.cache,
      concurrency: step.concurrency,
    }),
    ...(step.matrix !== undefined
      ? { parallel: { matrix: lowerGitlabMatrix(step.matrix) } }
      : {}),
    ...(step.beforeScript ? { beforeScript: step.beforeScript } : {}),
    ...(step.afterScript ? { afterScript: step.afterScript } : {}),
    ...resolveContinueOnError(step),
    ...resolveRetryConfig(step),
    ...(release ? { release } : {}),
    ...(pages ? { pages } : {}),
    ...(step.delay ? { when: "delayed" as const, start_in: step.delay } : {}),
  };
}

/**
 * If the step has a condition, apply it to the merged rules.
 *
 * Status conditions (success/failure/always/never) map to GitLab `when`
 * values, not `if:` expressions. GitLab's `if:` does not have equivalents for
 * `on_success`/`on_failure` — those are `when` semantics. Emitting empty `if:`
 * strings (as the previous code did for success/failure) produces invalid YAML.
 *
 * Step-output conditions reference dotenv variables from a producer job's
 * artifacts. GitLab evaluates all job rules during pipeline creation, before
 * any job runs — so dotenv variables are not available at that point. Reject
 * step-output conditions with an error until runtime-safe handling exists.
 *
 * Context and expression conditions are AND'd with each rule's `if` expression.
 * GitLab evaluates rules in order and stops at the first match, so appending
 * the condition as a separate rule would bypass it when a trigger rule matches.
 */
function applyStepCondition(
  mergedRules: readonly GitlabRule[],
  step: StepDefinition,
  jobIdMap: Map<string, string>,
): readonly GitlabRule[] {
  if (step.condition === undefined) return mergedRules;

  // Status conditions → map to GitLab rules `when` values.
  if (step.condition.kind === "status") {
    const when = statusToGitlabWhen(step.condition.status);
    if (mergedRules.length === 0) {
      return [{ when }];
    }
    return mergedRules.map((rule) => ({ ...rule, when }));
  }

  // Step-output conditions → reject. Producer outputs are dotenv variables
  // that GitLab cannot evaluate during pipeline creation (when rules are
  // evaluated). Runtime-safe handling does not yet exist.
  if (step.condition.kind === "step") {
    throw new GitlabTargetError(
      `step '${step.id}' has a step-output condition (${step.condition.step}.${step.condition.output}), which GitLab cannot evaluate during pipeline creation — dotenv variables from producer jobs are not available when rules are evaluated`,
      "LOWER_FAILED",
    );
  }

  // Context and expression conditions → AND with each rule's if expression.
  const condExpr = lowerGitlabConditionExpr(step.condition, jobIdMap);
  let rules = mergedRules.map((rule) => {
    if (condExpr === undefined) return rule;
    const ifExpr =
      rule.if !== undefined ? `(${rule.if}) && (${condExpr})` : condExpr;
    return { ...rule, if: ifExpr };
  });
  if (rules.length === 0 && condExpr !== undefined) {
    rules = [{ if: condExpr }];
  }
  return rules;
}

/**
 * Map a Sverka step status condition to a GitLab rules `when` value.
 * - success → on_success (run only if all parent jobs succeed — GitLab default)
 * - failure → on_failure (run only if at least one parent job fails)
 * - always  → always
 * - never   → never
 */
function statusToGitlabWhen(status: StepStatus): string {
  switch (status) {
    case "always":
      return "always";
    case "never":
      return "never";
    case "success":
      return "on_success";
    case "failure":
      return "on_failure";
  }
}

/** Resolve continueOnError to GitLab allowFailure field. */
function resolveContinueOnError(step: StepDefinition): Partial<GitlabJob> {
  if (step.continueOnError === undefined) return {};
  return {
    allowFailure:
      typeof step.continueOnError === "boolean"
        ? step.continueOnError
        : { exitCodes: step.continueOnError.exitCodes },
  };
}

/** Resolve retry configuration to GitLab retry field. */
function resolveRetryConfig(step: StepDefinition): Partial<GitlabJob> {
  if (step.retry === undefined) return {};
  return {
    retry: {
      max: step.retry.max,
      ...(step.retry.when ? { when: step.retry.when } : {}),
      ...(step.retry.exitCodes ? { exitCodes: step.retry.exitCodes } : {}),
    },
  };
}

function mergeNeeds(
  step: StepDefinition,
  jobIdMap: Map<string, string>,
  importNeeds: readonly string[],
): string[] {
  // Merge explicit scheduling dependencies with artifact-import dependencies.
  return [
    ...new Set([
      ...lowerDependencies(step.dependencies, jobIdMap),
      ...importNeeds,
    ]),
  ];
}

function lowerRuntime(
  step: StepDefinition,
  baseVariables: Record<string, string>,
): { image?: string; variables: Record<string, string> } {
  const runtime = step.runtime;
  const mode = runtime.mode ?? "host";

  if (mode === "container" && !runtime.image) {
    throw new GitlabTargetError(
      `step '${step.id}' uses container mode without an image`,
      "LOWER_FAILED",
    );
  }
  const image = mode === "container" ? runtime.image : undefined;

  const variables: Record<string, string> = { ...baseVariables };
  if (runtime.env) {
    Object.assign(variables, runtime.env);
  }
  if (runtime.secrets) {
    for (const secret of runtime.secrets) {
      variables[secret] = `$${secret}`;
    }
  }
  // Spec 26: network allowlist annotation (GitLab has no native per-job egress control).
  if (runtime.network && runtime.network.allowed.length > 0) {
    variables["SVERKA_NETWORK_ALLOWLIST"] = runtime.network.allowed.join(",");
  }

  return { ...(image ? { image } : {}), variables };
}

/**
 * Safe-outputs (Spec 25): GitLab has no per-job permission block.
 * Steps with declared writes receive CI variables corresponding to their
 * declared write kinds (e.g. SV_WRITE_DEPLOY=true). Steps without writes
 * receive no SV_WRITE_* variables.
 * Spec 54: agent steps are excluded — their writes are applied through
 * the separate `__apply` job and they must carry no write-side signals.
 */
function lowerWriteVariables(step: StepDefinition): Record<string, string> {
  if (step.operations.some((op) => op.kind === "agent")) return {};
  const writes = step.permissions?.write;
  if (!writes || writes.length === 0) return {};
  const vars: Record<string, string> = {};
  for (const decl of writes) {
    const varName = `SV_WRITE_${decl.kind.toUpperCase().replace(/-/g, "_")}`;
    vars[varName] = "true";
  }
  return vars;
}

interface JobFieldContext {
  image: string | undefined;
  artifacts:
    | {
        paths?: string[];
        reports?: Record<string, unknown>;
        expireIn?: string;
        access?: string;
        when?: string;
      }
    | undefined;
  variables: Record<string, string>;
  rules: readonly GitlabRule[];
  timeout: number | undefined;
  interruptible: boolean | undefined;
  runner: { labels: readonly string[]; group?: string } | undefined;
  identity:
    { tokens: Readonly<Record<string, { audience: string }>> } | undefined;
  services: readonly ServiceContainer[] | undefined;
  environment: EnvironmentSpec | undefined;
  cache: CacheSpec | undefined;
  concurrency: ConcurrencySpec | undefined;
}

/** Build core job fields: image, artifacts, variables, rules. */
function buildJobCoreFields(ctx: JobFieldContext): Partial<GitlabJob> {
  return {
    ...(ctx.image ? { image: ctx.image } : {}),
    ...(ctx.artifacts ? { artifacts: ctx.artifacts } : {}),
    ...(Object.keys(ctx.variables).length > 0
      ? { variables: ctx.variables }
      : {}),
    ...(ctx.rules.length > 0 ? { rules: ctx.rules } : {}),
  };
}

/** Build runtime/execution fields: timeout, interruptible, runner tags, id_tokens. */
function buildJobRuntimeFields(ctx: JobFieldContext): Partial<GitlabJob> {
  return {
    ...(ctx.timeout !== undefined
      ? { timeout: `${Math.ceil(ctx.timeout / 60000)}m` }
      : {}),
    ...(ctx.interruptible !== undefined
      ? { interruptible: ctx.interruptible }
      : {}),
    ...(ctx.runner !== undefined ? { tags: ctx.runner.labels } : {}),
    ...lowerIdTokens(ctx.identity),
  };
}

/** Build environment-related fields: services, environment, cache, concurrency. */
function buildJobEnvFields(ctx: JobFieldContext): Partial<GitlabJob> {
  return {
    ...(ctx.services !== undefined && ctx.services.length > 0
      ? { services: lowerGitlabServices(ctx.services) }
      : {}),
    ...(ctx.environment !== undefined
      ? { environment: lowerGitlabEnvironment(ctx.environment) }
      : {}),
    ...(ctx.cache !== undefined ? { cache: lowerGitlabCache(ctx.cache) } : {}),
    ...(ctx.concurrency !== undefined
      ? { resourceGroup: ctx.concurrency.group }
      : {}),
  };
}

function buildJobFields(ctx: JobFieldContext): Partial<GitlabJob> {
  return {
    ...buildJobCoreFields(ctx),
    ...buildJobRuntimeFields(ctx),
    ...buildJobEnvFields(ctx),
  };
}

/** Lower identity tokens to GitLab id_tokens field. */
function lowerIdTokens(
  identity: JobFieldContext["identity"],
): Partial<Pick<GitlabJob, "idTokens">> {
  if (identity === undefined) return {};
  const idTokens: Record<string, { aud: string }> = {};
  for (const [name, spec] of Object.entries(identity.tokens)) {
    idTokens[name] = { aud: spec.audience };
  }
  return Object.keys(idTokens).length > 0 ? { idTokens } : {};
}

/**
 * Lower cache spec to GitLab cache keyword.
 */
function lowerGitlabCache(cache: CacheSpec): GitlabCache {
  return {
    paths: cache.paths,
    key: cache.key,
    ...(cache.policy !== undefined ? { policy: cache.policy } : {}),
    ...(cache.restoreKeys !== undefined
      ? { fallbackKeys: cache.restoreKeys }
      : {}),
  };
}

/**
 * Lower environment spec to GitLab environment map.
 */
function lowerGitlabEnvironment(env: EnvironmentSpec): GitlabEnvironment {
  return {
    name: env.name,
    ...(env.url !== undefined ? { url: env.url } : {}),
    ...(env.action !== undefined ? { action: env.action } : {}),
    ...(env.tier !== undefined ? { deploymentTier: env.tier } : {}),
  };
}

/**
 * Lower service containers to GitLab services array.
 * ports are not supported by GitLab and are dropped.
 */
function lowerGitlabServices(
  services: readonly ServiceContainer[],
): readonly GitlabService[] {
  return services.map((svc) => ({
    name: svc.image,
    // Fall back to the portable service name so scripts can reach it by its declared name.
    alias: svc.alias ?? svc.name,
    ...(svc.entrypoint !== undefined
      ? { entrypoint: [...svc.entrypoint] }
      : {}),
    ...(svc.command !== undefined ? { command: [...svc.command] } : {}),
    ...(svc.env !== undefined ? { variables: { ...svc.env } } : {}),
  }));
}

/**
 * Merge trigger-derived rules with step-level rules.
 * Step-level rules are appended after trigger rules.
 */
function mergeRules(
  triggerRules: readonly GitlabRule[],
  stepRules:
    | readonly {
        if?: string;
        changes?: readonly string[];
        exists?: readonly string[];
        when?: string;
        variables?: Readonly<Record<string, string>>;
      }[]
    | undefined,
): readonly GitlabRule[] {
  if (stepRules === undefined || stepRules.length === 0) {
    return triggerRules;
  }
  const result: GitlabRule[] = [...triggerRules];
  for (const rule of stepRules) {
    const gitlabRule: GitlabRule = {
      ...(rule.if !== undefined ? { if: rule.if } : {}),
      ...(rule.when !== undefined ? { when: rule.when } : {}),
      ...(rule.changes !== undefined ? { changes: rule.changes } : {}),
      ...(rule.exists !== undefined ? { exists: rule.exists } : {}),
      ...(rule.variables !== undefined ? { variables: rule.variables } : {}),
    };
    result.push(gitlabRule);
  }
  return result;
}

/**
 * Map dependencies to job needs.
 */
function lowerDependencies(
  deps: readonly Dependency[],
  jobIdMap: Map<string, string>,
): readonly string[] {
  const needs = new Set<string>();
  for (const dep of deps) {
    const jobId = jobIdMap.get(dep.producer) ?? dep.producer;
    needs.add(jobId);
  }
  return [...needs];
}

/**
 * Mutable accumulator for lowering operations.
 */
interface OperationAccumulator {
  readonly script: string[];
  readonly artifactPaths: string[];
  readonly importNeeds: string[];
  readonly reportEntries: Record<string, unknown>;
  readonly inputs: readonly Reference[];
  hasDotenv: boolean;
  artifactRetention: string | undefined;
  artifactAccess: string | undefined;
  release: GitlabRelease | undefined;
  pages: GitlabPages | undefined;
  // exportStdout ops bind to the most recent shell op's captured stdout.
  // stdoutTargetIndex marks that op's entry inside script; stdoutNames are
  // the artifact names declared against it; stdoutArtifacts flips
  // artifacts:when to "always" because the runtime writes the file even on
  // step failure.
  stdoutTargetIndex: number | undefined;
  stdoutNames: string[];
  stdoutArtifacts: boolean;
  readonly workingDir: string | undefined;
  /** Spec 54 — env vars produced by an `agent` op (SVERKA_AGENT_*). */
  readonly agentVariables: Record<string, string>;
  agentOpSeen: boolean;
}

/**
 * Map operations to script entries, artifacts, and dependencies.
 * Scalar outputs are written to a dotenv report file.
 */
function lowerOperations(
  step: StepDefinition,
  jobId: string,
  jobIdMap: Map<string, string>,
  mentions: readonly string[] | undefined,
): {
  script: string[];
  artifacts?: {
    paths?: string[];
    reports?: Record<string, unknown>;
    expireIn?: string;
    access?: string;
    when?: string;
  };
  needs: string[];
  variables: Record<string, string>;
  release?: GitlabRelease;
  pages?: GitlabPages;
} {
  const acc: OperationAccumulator = {
    script: [],
    artifactPaths: [],
    importNeeds: [],
    reportEntries: {},
    inputs: step.inputs,
    hasDotenv: false,
    artifactRetention: undefined,
    artifactAccess: undefined,
    release: undefined,
    pages: undefined,
    stdoutTargetIndex: undefined,
    stdoutNames: [],
    stdoutArtifacts: false,
    workingDir: step.runtime.workingDir,
    agentVariables: {},
    agentOpSeen: false,
  };

  for (const op of step.operations) {
    lowerOperation(op, jobId, acc, jobIdMap, mentions);
  }

  return assembleOperationResult(acc, step);
}

/**
 * Lower a shell operation, handling background execution.
 */
function lowerShellOp(
  op: Extract<OperationDefinition, { kind: "shell" }>,
  acc: OperationAccumulator,
  jobIdMap: Map<string, string>,
): void {
  // Seal any pending stdout capture before the new command becomes the most
  // recent shell op.
  sealStdoutCapture(acc);
  const translated = translateGitlabCommand(op.command, acc.inputs, jobIdMap);
  // F-49: background shell → append & for async execution.
  acc.script.push(op.background ? `${translated} &` : translated);
  acc.stdoutTargetIndex = acc.script.length - 1;
}

/**
 * Bind the pending stdout artifact names to the most recent shell op: wrap
 * that op's script line so its stdout is also written to the declared file(s)
 * and record the files as job artifacts.
 */
function sealStdoutCapture(acc: OperationAccumulator): void {
  if (acc.stdoutTargetIndex === undefined || acc.stdoutNames.length === 0) {
    return;
  }
  acc.script[acc.stdoutTargetIndex] = wrapStdoutCaptureLine(
    acc.script[acc.stdoutTargetIndex]!,
    acc.stdoutNames,
  );
  // The capture writes the file inside the step's working directory when one
  // is set (the script cds there first); artifacts:paths is repo-relative.
  acc.artifactPaths.push(
    ...acc.stdoutNames.map((name) =>
      acc.workingDir ? `${acc.workingDir}/${name}` : name,
    ),
  );
  acc.stdoutArtifacts = true;
  acc.stdoutNames = [];
}

/**
 * Lower a single operation, mutating the accumulator.
 */
function lowerOperation(
  op: OperationDefinition,
  stepId: string,
  acc: OperationAccumulator,
  jobIdMap: Map<string, string>,
  mentions: readonly string[] | undefined,
): void {
  switch (op.kind) {
    case "shell":
      lowerShellOp(op, acc, jobIdMap);
      break;
    case "agent":
      lowerAgentOp(op, stepId, acc, jobIdMap, mentions);
      break;
    case "exportOutput":
      lowerExportOutput(op, stepId, acc);
      break;
    case "exportArtifact":
      lowerExportArtifact(op, acc);
      break;
    case "exportStdout":
      if (acc.stdoutTargetIndex === undefined) {
        throw new GitlabTargetError(
          `step '${stepId}' declares stdout artifact '${op.name}' but no shell output was captured`,
          "LOWER_FAILED",
        );
      }
      acc.stdoutNames.push(op.name);
      break;
    case "importArtifact":
      acc.importNeeds.push(jobIdMap.get(op.from) ?? op.from);
      break;
    case "diagnostic":
      acc.script.push(`echo ${shellQuoteSingle(op.message)}`);
      break;
    case "report":
      lowerReport(op, acc);
      break;
    case "release":
      acc.release = lowerReleaseOp(op);
      break;
    case "deployPages":
      lowerDeployPages(op, acc);
      break;
    default:
      throw new GitlabTargetError(
        `unsupported operation kind: ${JSON.stringify((op as OperationDefinition).kind)}`,
        "LOWER_FAILED",
      );
  }
}

/**
 * Spec 54 — lower an agent operation to the emulated `sverka agent` job
 * contract: the step script invokes the version-pinned sverka CLI, which
 * resolves the configured driver from SVERKA_AGENT_* env vars, runs the
 * agent, and writes `agent-result.json` + `sverka-writes.json` artifacts.
 * The prompt template is translated with the same ${...} → $VAR mapping
 * used for shell commands (GitLab expands variables inside `variables:`).
 */
function lowerAgentOp(
  op: Extract<OperationDefinition, { kind: "agent" }>,
  stepId: string,
  acc: OperationAccumulator,
  jobIdMap: Map<string, string>,
  mentions: readonly string[] | undefined,
): void {
  if (acc.agentOpSeen) {
    throw new GitlabTargetError(
      `step '${stepId}' has multiple agent operations — the gitlab target supports at most one per step`,
      "LOWER_FAILED",
    );
  }
  acc.agentOpSeen = true;
  sealStdoutCapture(acc);
  emitMentionMarkers(acc, mentions);
  // runtime.workingDir cds the script into a subdir — artifacts:paths is
  // always project-root-relative, so the CLI writes under $CI_PROJECT_DIR.
  acc.script.push(
    acc.workingDir !== undefined
      ? sverkaCli('agent --output-dir "$CI_PROJECT_DIR"')
      : sverkaCli("agent"),
  );
  acc.artifactPaths.push(SVERKA_AGENT_RESULT_FILE, SVERKA_WRITES_FILE);
  acc.stdoutTargetIndex = undefined;
  acc.agentVariables.SVERKA_AGENT_ENGINE = op.engine;
  if (op.model !== undefined) {
    acc.agentVariables.SVERKA_AGENT_MODEL = op.model;
  }
  acc.agentVariables.SVERKA_AGENT_PROMPT = translateGitlabCommand(
    op.prompt,
    acc.inputs,
    jobIdMap,
  );
  if (op.maxTokens !== undefined) {
    acc.agentVariables.SVERKA_AGENT_MAX_TOKENS = String(op.maxTokens);
  }
}

/** Echo markers + SVERKA_MENTION env for the in-job mention re-check. */
function emitMentionMarkers(
  acc: OperationAccumulator,
  mentions: readonly string[] | undefined,
): void {
  for (const mention of mentions ?? []) {
    const marker = `# sverka:mention: ${mention}`;
    acc.script.push(`echo ${shellQuoteSingle(marker)}`);
  }
  if (mentions !== undefined && mentions.length > 0) {
    // Multiple comment entries can reach this job with different mentions —
    // the env var carries all of them so the in-job re-check accepts any.
    acc.agentVariables.SVERKA_MENTION =
      mentions.length === 1 ? mentions[0]! : JSON.stringify(mentions);
  }
}

/**
 * Lower an exportOutput operation into a dotenv echo line.
 */
function lowerExportOutput(
  op: Extract<OperationDefinition, { kind: "exportOutput" }>,
  stepId: string,
  acc: OperationAccumulator,
): void {
  const key = `${stepId}_${op.name}`;
  const name = shellEscapeDoubleQuoted(key);
  acc.script.push(`echo "${name}=\${${op.name}}" >> ${DOTENV_REPORT_FILE}`);
  acc.hasDotenv = true;
}

/**
 * Lower an exportArtifact operation, recording paths and retention metadata.
 */
function lowerExportArtifact(
  op: Extract<OperationDefinition, { kind: "exportArtifact" }>,
  acc: OperationAccumulator,
): void {
  acc.artifactPaths.push(op.path);
  if (op.retention !== undefined) acc.artifactRetention = op.retention;
  if (op.access !== undefined) acc.artifactAccess = op.access;
}

/**
 * Lower a report operation into a GitLab artifacts:reports entry.
 */
function lowerReport(
  op: Extract<OperationDefinition, { kind: "report" }>,
  acc: OperationAccumulator,
): void {
  const key = gitlabReportKey(op.spec.type);
  if (op.spec.type === "coverage") {
    acc.reportEntries[key] = {
      coverage_format: op.spec.format ?? "cobertura",
      path: op.spec.path,
    };
  } else {
    acc.reportEntries[key] = op.spec.path;
  }
}

/**
 * Lower a release operation to a GitLab release keyword.
 * Assets are file paths → emit as links with placeholder URLs
 * (GitLab requires URLs, not file paths).
 */
function lowerReleaseOp(
  op: Extract<OperationDefinition, { kind: "release" }>,
): GitlabRelease {
  const links = (op.assets ?? []).map((path) => ({
    name: path.split("/").pop() ?? path,
    // Use GitLab CI job artifact URL variables so links resolve to the actual artifact.
    url: `$CI_PROJECT_URL/-/jobs/$CI_JOB_ID/artifacts/file/${path}`,
  }));
  return {
    tag_name: op.tag,
    ...(op.name ? { name: op.name } : {}),
    ...(op.description ? { description: op.description } : {}),
    ...(links.length > 0 ? { assets: { links } } : {}),
    ...(op.draft !== undefined ? { draft: op.draft } : {}),
  };
}

/**
 * Lower a deployPages operation to a GitLab pages keyword.
 * GitLab 17.6+ accepts any job name when the job sets the `pages` keyword.
 * The path is also added as an artifact.
 */
function lowerDeployPages(
  op: Extract<OperationDefinition, { kind: "deployPages" }>,
  acc: OperationAccumulator,
): void {
  acc.pages = {
    publish: op.path,
    ...(op.prefix ? { path_prefix: op.prefix } : {}),
  };
  // GitLab pages requires the path as an artifact.
  acc.artifactPaths.push(op.path);
}

/**
 * Assemble the final lowerOperations result from the accumulator.
 */
function assembleOperationResult(
  acc: OperationAccumulator,
  step: StepDefinition,
): {
  script: string[];
  artifacts?: {
    paths?: string[];
    reports?: Record<string, unknown>;
    expireIn?: string;
    access?: string;
    when?: string;
  };
  needs: string[];
  variables: Record<string, string>;
  release?: GitlabRelease;
  pages?: GitlabPages;
} {
  sealStdoutCapture(acc);
  const artifacts: {
    paths?: string[];
    reports?: Record<string, unknown>;
    expireIn?: string;
    access?: string;
    when?: string;
  } = {};
  if (acc.artifactPaths.length > 0) {
    artifacts.paths = acc.artifactPaths;
  }
  if (acc.stdoutArtifacts) {
    // Stdout artifacts are written even when the shell command fails, so
    // the upload must not be limited to on_success.
    artifacts.when = "always";
  }
  if (acc.hasDotenv) {
    acc.reportEntries.dotenv = DOTENV_REPORT_FILE;
  }
  if (Object.keys(acc.reportEntries).length > 0) {
    artifacts.reports = acc.reportEntries;
  }
  if (acc.artifactRetention !== undefined) {
    artifacts.expireIn = parseGitlabExpireIn(acc.artifactRetention);
  }
  if (acc.artifactAccess !== undefined) {
    artifacts.access = acc.artifactAccess;
  }

  if (step.runtime.workingDir && acc.script.length > 0) {
    // Shell-quote the directory to prevent injection and handle spaces
    const escapedDir = shellQuoteSingle(step.runtime.workingDir);
    acc.script.unshift(`cd ${escapedDir}`);
  }

  return {
    script: acc.script,
    ...(Object.keys(artifacts).length > 0 ? { artifacts } : {}),
    needs: acc.importNeeds,
    variables: acc.agentVariables,
    ...(acc.release ? { release: acc.release } : {}),
    ...(acc.pages ? { pages: acc.pages } : {}),
  };
}

/**
 * Convert Sverka retention duration to GitLab expire_in format.
 * "7d" → "7 days", "1h" → "1 hours", "30m" → "30 minutes", "never" → "never".
 */
function parseGitlabExpireIn(retention: string): string {
  if (retention === "never") return "never";
  const match = /^(\d+)([dhm])$/.exec(retention);
  if (match === null) return retention;
  const value = match[1]!;
  const unit = match[2];
  if (unit === "d") return `${value} days`;
  if (unit === "h") return `${value} hours`;
  if (unit === "m") return `${value} minutes`;
  return retention;
}

/**
 * Map Sverka report type to GitLab artifacts:reports key.
 */
function gitlabReportKey(type: string): string {
  const map: Record<string, string> = {
    junit: "junit",
    coverage: "coverage_report",
    dotenv: "dotenv",
    sast: "sast",
    dast: "dast",
    dependencyScanning: "dependency_scanning",
    containerScanning: "container_scanning",
    licenseScanning: "license_scanning",
    performance: "performance",
    metrics: "metrics",
    terraform: "terraform",
    quality: "quality",
    sarif: "sast",
  };
  return map[type] ?? type;
}

/**
 * Produce a deterministic JSON string literal (quoted) for a value.
 */
function quoteJsonString(value: string): string {
  return `"${value.replace(/[\\"\n\r\t\b\f\u0000-\u001f]/g, (ch) => {
    const mapped = JSON_STRING_ESCAPES[ch];
    return mapped ?? `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`;
  })}"`;
}

const JSON_STRING_ESCAPES: Readonly<Record<string, string>> = {
  '"': '\\"',
  "\\": "\\\\",
  "\n": "\\n",
  "\r": "\\r",
  "\t": "\\t",
  "\b": "\\b",
  "\f": "\\f",
};

/**
 * Escape a string for use inside double quotes in a POSIX shell.
 */
function shellEscapeDoubleQuoted(value: string): string {
  return value.replace(/[\\"`$]/g, "\\$&");
}

/**
 * Collect pipeline-level variables from inputs.
 * Secret inputs are omitted from the generated variables block.
 */
function collectVariables(
  pipeline: PipelineDefinition,
): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const [name, input] of Object.entries(pipeline.inputs)) {
    if (input.secret) {
      continue;
    }
    if (input.default !== undefined) {
      vars[name] = String(input.default);
    }
  }
  return vars;
}

// ---------------------------------------------------------------------------
// Matrix lowering (F-15)
// ---------------------------------------------------------------------------

type MatrixCombination = Record<string, MatrixValue>;

/**
 * Lower a MatrixSpec to a GitLab parallel:matrix array.
 * GitLab has no native include/exclude — exclude is emulated by filtering
 * combinations at synthesis time, include is appended to the array.
 */
function lowerGitlabMatrix(
  spec: MatrixSpec,
): readonly Record<string, unknown>[] {
  validateMatrixKeys(spec);
  const combinations = computeMatrixCombinations(
    spec.dimensions,
    spec.exclude ?? [],
  );
  const totalRows = combinations.length + (spec.include?.length ?? 0);
  if (totalRows > 200) {
    throw new GitlabTargetError(
      `GitLab matrix has ${totalRows} rows, exceeding the 200-row limit`,
      "MATRIX_TOO_LARGE",
    );
  }
  const includeEntries = (spec.include ?? []).map((entry) => ({ ...entry }));
  return [...combinations.map((c) => ({ ...c })), ...includeEntries];
}

/**
 * Validate that matrix dimension and include keys contain only valid
 * GitLab variable name characters: letters, digits, underscores.
 */
function validateMatrixKeys(spec: MatrixSpec): void {
  const validKey = /^[A-Za-z_]\w*$/;
  for (const key of Object.keys(spec.dimensions)) {
    if (!validKey.test(key)) {
      throw new GitlabTargetError(
        String.raw`invalid matrix dimension key '${key}': must match [A-Za-z_]\w*`,
        "INVALID_MATRIX",
      );
    }
  }
  if (spec.include) {
    for (const entry of spec.include) {
      for (const key of Object.keys(entry)) {
        if (!validKey.test(key)) {
          throw new GitlabTargetError(
            String.raw`invalid matrix include key '${key}': must match [A-Za-z_]\w*`,
            "INVALID_MATRIX",
          );
        }
      }
    }
  }
}

/**
 * Compute the cross-product of matrix dimensions, then filter out
 * combinations matching any exclude rule (partial match).
 */
function computeMatrixCombinations(
  dimensions: Readonly<Record<string, readonly MatrixValue[]>>,
  exclude: readonly Readonly<Record<string, MatrixValue>>[],
): readonly MatrixCombination[] {
  const keys = Object.keys(dimensions);
  if (keys.length === 0) return [];

  let combinations: MatrixCombination[] = [{}];
  for (const key of keys) {
    const values = dimensions[key];
    if (!values || values.length === 0) continue;
    const next: MatrixCombination[] = [];
    for (const combo of combinations) {
      for (const v of values) {
        next.push({ ...combo, [key]: v });
      }
    }
    combinations = next;
  }

  if (exclude.length === 0) return combinations;
  return combinations.filter((combo) => !matchesAny(combo, exclude));
}

/**
 * Check if a combination matches any exclude rule (partial match).
 */
function matchesAny(
  combo: MatrixCombination,
  rules: readonly Readonly<Record<string, MatrixValue>>[],
): boolean {
  for (const rule of rules) {
    const ruleEntries = Object.entries(rule);
    if (ruleEntries.length === 0) continue;
    if (ruleEntries.every(([k, v]) => combo[k] === v)) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Context ref translation (F-35)
// ---------------------------------------------------------------------------

const GITLAB_CONTEXT_MAP: Readonly<Record<string, string>> = {
  "git.sha": "$CI_COMMIT_SHA",
  "git.branch": "$CI_COMMIT_BRANCH",
  "git.tag": "$CI_COMMIT_TAG",
  "change.id": "$CI_MERGE_REQUEST_IID",
  "change.source": "$CI_PIPELINE_SOURCE",
  "change.target": "$CI_MERGE_REQUEST_TARGET_BRANCH_NAME",
  "change.draft": "$CI_MERGE_REQUEST_DRAFT",
  "event.type": "$CI_PIPELINE_SOURCE",
  // Spec 54 — webhook-contract event payload variables (trigger-supplied;
  // see engdocs/user/gitlab/webhook-setup.md).
  "event.comment.body": "$COMMENT_BODY",
  "event.comment.author": "$COMMENT_AUTHOR",
  "event.issue.iid": "$ISSUE_IID",
  "event.issue.title": "$ISSUE_TITLE",
  "event.mr.iid": "$MR_IID",
  "run.id": "$CI_PIPELINE_ID",
  "run.attempt": "$run_attempt",
};

/**
 * Translate a context ref (namespace.field) to GitLab variable syntax.
 */
function translateGitlabContextRef(namespace: string, field: string): string {
  const key = `${namespace}.${field}`;
  const mapped = GITLAB_CONTEXT_MAP[key];
  if (mapped) return mapped;
  // Dynamic namespaces: env.X, secrets.X, inputs.X → just $X
  if (namespace === "env" || namespace === "secrets") {
    return `$${field}`;
  }
  if (namespace === "matrix") {
    return `$${field.toUpperCase()}`;
  }
  // inputs.X → $[[ inputs.FIELD ]] (GitLab pipeline input syntax)
  if (namespace === "inputs") {
    return `$[[ inputs.${field} ]]`;
  }
  // Unknown — fail lowering rather than emit invalid expression
  throw new GitlabTargetError(
    `unsupported context namespace '${namespace}' in GitLab lowering`,
    "LOWER_FAILED",
  );
}

/**
 * Translate a step ref to GitLab variable syntax: $<output> (from dotenv artifact).
 */
function translateGitlabStepRef(ref: StepRef): string {
  return `$${ref.output}`;
}

/**
 * Build a lookup map from placeholder key to Reference from the step's inputs.
 */
function buildGitlabInputLookup(
  inputs: readonly Reference[],
): Map<string, Reference> {
  const map = new Map<string, Reference>();
  for (const ref of inputs) {
    if (ref.kind === "context") {
      map.set(`${ref.namespace}.${ref.field}`, ref);
    } else if (ref.kind === "step") {
      map.set(`${ref.step}.${ref.output}`, ref);
    }
  }
  return map;
}

/**
 * Translate ${...} placeholders in a command string to GitLab variable syntax.
 */
function translateGitlabCommand(
  command: string,
  inputs: readonly Reference[],
  _jobIdMap: Map<string, string>,
): string {
  const lookup = buildGitlabInputLookup(inputs);
  return command.replace(/\$\{([^{}]+)\}/g, (_, key: string) => {
    const ref = lookup.get(key);
    if (ref === undefined) {
      return `\${${key}}`;
    }
    if (ref.kind === "context") {
      return translateGitlabContextRef(ref.namespace, ref.field);
    }
    return translateGitlabStepRef(ref);
  });
}

/**
 * Lower a step condition to a GitLab if: expression string (without wrapping in a rule).
 * Returns the raw expression that can be combined with trigger rule conditions.
 */
function lowerGitlabConditionExpr(
  condition: Reference | Expression | StatusCondition,
  _jobIdMap: Map<string, string>,
): string {
  if (condition.kind === "status") {
    // GitLab status conditions map to when: field, not if: expression.
    // Return a sentinel that the caller can use to set when: instead.
    // For if: expression purposes: success = no restriction, always = true, never = false.
    if (condition.status === "always") return "true";
    if (condition.status === "never") return "false";
    return ""; // success/failure — no if: restriction (when: handles it)
  }
  if (condition.kind === "context") {
    return translateGitlabContextRef(condition.namespace, condition.field);
  }
  if (condition.kind === "step") {
    // Step ref condition — truthiness check on the output variable
    return translateGitlabStepRef(condition);
  }
  // Expression — translate each ${...} placeholder, no single-quote wrapping
  const lookup = buildGitlabInputLookup(condition.refs);
  return condition.template.replace(/\$\{([^{}]+)\}/g, (_, key: string) => {
    const ref = lookup.get(key);
    if (ref === undefined) return `\${${key}}`;
    if (ref.kind === "context") {
      return translateGitlabContextRef(ref.namespace, ref.field);
    }
    return translateGitlabStepRef(ref);
  });
}

/**
 * Lower a step condition to a GitLab rule with an if: expression.
 */
function lowerGitlabCondition(
  condition: Reference | Expression | StatusCondition,
  jobIdMap: Map<string, string>,
): GitlabRule {
  return { if: lowerGitlabConditionExpr(condition, jobIdMap) };
}
