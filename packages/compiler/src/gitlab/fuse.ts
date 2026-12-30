// Job fusion for the GitLab target: steps carrying a shared `job` group
// hint compile into one CI job. Same semantics as the GitHub target
// (see github/fuse.ts): members run as a concatenated script ordered
// producers-before-consumers, needs is the union minus self-references.

import type { StepDefinition } from "@sverka/workflow";
import { GitlabTargetError } from "./errors.js";
import type { GitlabJob } from "./types.js";

/**
 * Fuse jobs that share an id (because their steps carry the same `job`
 * hint) into single jobs. Jobs with unique ids pass through unchanged.
 */
export function fuseGroupedJobs(
  jobs: readonly GitlabJob[],
  steps: readonly StepDefinition[],
  jobIdMap: ReadonlyMap<string, string>,
  defaults?: {
    beforeScript?: readonly string[] | undefined;
    afterScript?: readonly string[] | undefined;
  },
): readonly GitlabJob[] {
  const counts = new Map<string, number>();
  for (const job of jobs) {
    counts.set(job.id, (counts.get(job.id) ?? 0) + 1);
  }
  if ([...counts.values()].every((n) => n === 1)) {
    return [...jobs];
  }

  validateGroupedSteps(steps);

  const result: GitlabJob[] = [];
  const seen = new Set<string>();
  for (const job of jobs) {
    if (seen.has(job.id)) continue;
    seen.add(job.id);
    const members = jobs.filter((j) => j.id === job.id);
    if (members.length === 1) {
      result.push(job);
      continue;
    }
    result.push(mergeMembers(members, steps, jobIdMap, defaults));
  }
  return result;
}

/** Same restrictions as the GitHub target: matrix legs, agent ops, and
 * job-output wiring assume one step per job. Value dependencies between
 * group members cannot resolve inside one job. */
function validateGroupedSteps(steps: readonly StepDefinition[]): void {
  const groups = new Map<string, StepDefinition[]>();
  for (const step of steps) {
    if (step.job === undefined) continue;
    const list = groups.get(step.job) ?? [];
    list.push(step);
    groups.set(step.job, list);
  }
  for (const [group, members] of groups) {
    if (members.length < 2) continue;
    for (const member of members) {
      validateMember(group, member, new Set(members.map((m) => m.id)), steps);
    }
  }
}

function fail(message: string): never {
  throw new GitlabTargetError(message, "LOWER_FAILED");
}

function validateMember(
  group: string,
  member: StepDefinition,
  memberIds: ReadonlySet<string>,
  steps: readonly StepDefinition[],
): void {
  if (member.matrix !== undefined) {
    fail(
      `step '${member.id}' in job group '${group}' uses matrix — matrix steps cannot share a job`,
    );
  }
  if (
    member.call !== undefined ||
    member.childPipeline !== undefined ||
    member.downstream !== undefined
  ) {
    fail(
      `step '${member.id}' in job group '${group}' is a pipeline call — a trigger job cannot carry sibling script lines; split the group`,
    );
  }
  if (member.runtime?.workingDir !== undefined) {
    fail(
      `step '${member.id}' in job group '${group}' sets a working directory — inside one job a leading cd leaks into the next member's commands; split the group`,
    );
  }
  if (member.condition !== undefined) {
    fail(
      `step '${member.id}' in job group '${group}' uses a condition — inside one job it cannot gate individual script lines; split the group`,
    );
  }
  for (const op of member.operations) {
    if (op.kind === "agent" || op.kind === "exportOutput") {
      fail(
        `step '${member.id}' in job group '${group}' uses ${op.kind} operations — these cannot share a job yet; split the group`,
      );
    }
  }
  for (const dep of member.dependencies) {
    validateDependency(group, member, dep, memberIds, steps);
  }
}

function validateDependency(
  group: string,
  member: StepDefinition,
  dep: StepDefinition["dependencies"][number],
  memberIds: ReadonlySet<string>,
  steps: readonly StepDefinition[],
): void {
  if (dep.kind === "value" && memberIds.has(dep.producer)) {
    fail(
      `step '${member.id}' in job group '${group}' has a value dependency on group member '${dep.producer}' — value outputs cannot cross steps inside one job; use artifacts or split the group`,
    );
  }
  if (memberIds.has(dep.producer)) return;
  const hit = [...transitiveProducers(dep.producer, steps)].find((id) =>
    memberIds.has(id),
  );
  if (hit !== undefined) {
    fail(
      `step '${member.id}' in job group '${group}' depends on '${dep.producer}', which transitively depends on group member '${hit}' — fusion would create a circular needs; split the group`,
    );
  }
}

function transitiveProducers(
  start: string,
  steps: readonly StepDefinition[],
): ReadonlySet<string> {
  const byId = new Map(steps.map((s) => [s.id, s]));
  const out = new Set<string>();
  // Explicit stack — deep pipelines must not depend on call-stack depth.
  const startStep = byId.get(start);
  // Reverse push order so the pop order matches the original recursive
  // depth-first traversal — diagnostics keep identifying the same step.
  const stack = startStep
    ? startStep.dependencies.map((d) => d.producer).reverse()
    : [];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (out.has(id)) continue;
    out.add(id);
    const step = byId.get(id);
    if (!step) continue;
    for (let i = step.dependencies.length - 1; i >= 0; i--) {
      stack.push(step.dependencies[i]!.producer);
    }
  }
  return out;
}

/** Job-level properties a fusion would silently collapse onto the first
 * member — divergence drops a protection one member relied on. */
const FUSION_CRITICAL_PROPS = [
  "environment",
  "image",
  "services",
  "rules",
  "cache",
  "timeout",
  "allowFailure",
  "retry",
  "parallel",
  "interruptible",
  "tags",
  "idTokens",
  "resourceGroup",
  "when",
  "start_in",
  "release",
  "pages",
] as const;

function assertMergeable(members: readonly GitlabJob[]): void {
  const first = members[0]!;
  for (const prop of FUSION_CRITICAL_PROPS) {
    const reference = stableJson(first[prop] ?? null);
    for (const member of members.slice(1)) {
      if (stableJson(member[prop] ?? null) !== reference) {
        throw new GitlabTargetError(
          `job group '${first.id}' members disagree on '${prop}' — fusing them would silently apply one member's ${prop} to all; split the group or align the members`,
          "LOWER_FAILED",
        );
      }
    }
  }
}

function stableJson(value: unknown): string {
  return JSON.stringify(sortKeysDeep(value));
}

function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, sortKeysDeep(v)]),
    );
  }
  return value;
}

/** Artifact specs merge across members: paths union. Any divergence in
 * the non-path properties (reports, expireIn, access, when) is a compile
 * error — picking one member's spec would silently drop another's. */
function mergeArtifacts(
  ordered: readonly GitlabJob[],
  groupId: string,
): GitlabJob["artifacts"] {
  const specs = ordered
    .map((m) => m.artifacts)
    .filter((a): a is NonNullable<typeof a> => a !== undefined);
  if (specs.length === 0) return undefined;
  const stable = (value: unknown): string =>
    JSON.stringify(sortKeysDeep(value));
  const stripPaths = (spec: NonNullable<GitlabJob["artifacts"]>) => {
    const { paths: _paths, ...rest } = spec;
    return rest;
  };
  const first = stable(stripPaths(specs[0]!));
  for (const spec of specs) {
    if (stable(stripPaths(spec)) !== first) {
      throw new GitlabTargetError(
        `job group '${groupId}' members disagree on artifact properties — fusing them would silently drop one member's reports/expiry; split the group or align the members`,
        "LOWER_FAILED",
      );
    }
  }
  const paths = [...new Set(specs.flatMap((s) => [...(s.paths ?? [])]))];
  return { ...specs[0]!, ...(paths.length > 0 ? { paths } : {}) };
}

function mergeMembers(
  members: readonly GitlabJob[],
  steps: readonly StepDefinition[],
  jobIdMap: ReadonlyMap<string, string>,
  defaults?: {
    beforeScript?: readonly string[] | undefined;
    afterScript?: readonly string[] | undefined;
  },
): GitlabJob {
  assertMergeable(members);
  const ordered = topoOrder(members, steps, jobIdMap);
  const first = ordered[0]!;

  // Hooks interleave per member: a consumer's setup may read files its
  // producer writes, so concatenating every beforeScript up front would
  // run it before those files exist. Each member contributes its
  // effective before+script block in topological order; afterScripts
  // (cleanup) collect at the very end. The effective hook is the
  // member's own when declared, the pipeline default otherwise — a
  // member relying on the default must still get it inside the group.
  // Hooks always fold per member: in the unfused pipeline each
  // member's job re-runs its setup before its commands, and fusing
  // must preserve that — a hook inherited once at job start cannot
  // re-arm state a later member depends on. When any folding happens
  // the fused job emits an empty overriding before_script so the
  // pipeline default does not leak back in at job start.
  const effectiveBefore = (m: GitlabJob) =>
    m.beforeScript ?? defaults?.beforeScript;
  const effectiveAfter = (m: GitlabJob) =>
    m.afterScript ?? defaults?.afterScript;
  const script = ordered.flatMap((m) => [
    ...(effectiveBefore(m) ?? []),
    ...m.script,
  ]);
  const afterScript = ordered.flatMap((m) => [...(effectiveAfter(m) ?? [])]);
  const anyBeforeFolded = ordered.some(
    (m) => (effectiveBefore(m)?.length ?? 0) > 0,
  );
  const needs = [
    ...new Set(ordered.flatMap((m) => m.needs).filter((n) => n !== first.id)),
  ];
  const variables: Record<string, string> = {};
  const varSource = new Map<string, string>();
  for (const member of ordered) {
    for (const [key, value] of Object.entries(member.variables ?? {})) {
      const existing = varSource.get(key);
      if (existing !== undefined && variables[key] !== value) {
        throw new GitlabTargetError(
          `job group '${first.id}' members set '${key}' to conflicting values — one job carries one environment; split the group or align the members`,
          "LOWER_FAILED",
        );
      }
      varSource.set(key, member.id);
      variables[key] = value;
    }
  }

  const artifacts = mergeArtifacts(ordered, first.id);

  const { beforeScript: _before, afterScript: _after, ...rest } = first;
  return {
    ...rest,
    script,
    needs,
    ...(artifacts !== undefined ? { artifacts } : {}),
    // The override must appear not only when setup commands folded:
    // a member's explicit empty beforeScript suppresses the pipeline
    // default, and dropping that override would re-enable setup the
    // member disabled. Same for afterScript.
    ...(anyBeforeFolded || ordered.some((m) => m.beforeScript !== undefined)
      ? { beforeScript: [] }
      : {}),
    ...(afterScript.length > 0 ||
    ordered.some((m) => m.afterScript !== undefined)
      ? { afterScript }
      : {}),
    ...(Object.keys(variables).length > 0 ? { variables } : {}),
  };
}

/** Order group members so producers precede their consumers. Members with
 * no internal dependency relation keep their original relative order. */
function topoOrder(
  members: readonly GitlabJob[],
  steps: readonly StepDefinition[],
  jobIdMap: ReadonlyMap<string, string>,
): readonly GitlabJob[] {
  const groupStepIds = steps
    .filter((s) => jobIdMap.get(s.id) === members[0]!.id)
    .map((s) => s.id);
  if (groupStepIds.length !== members.length) {
    return members;
  }
  const byProducer = new Map<string, GitlabJob>();
  groupStepIds.forEach((id, i) => byProducer.set(id, members[i]!));

  const stepById = new Map(steps.map((s) => [s.id, s]));
  const groupSet = new Set(groupStepIds);
  const result: GitlabJob[] = [];
  const placed = new Set<string>();
  const pending = [...groupStepIds];
  let guard = pending.length * pending.length + 1;
  while (pending.length > 0 && guard-- > 0) {
    const nextId = pending.find((id) =>
      stepById
        .get(id)!
        .dependencies.every(
          (d) => !groupSet.has(d.producer) || placed.has(d.producer),
        ),
    );
    if (nextId === undefined) break; // cycle — impossible in a valid DAG
    result.push(byProducer.get(nextId)!);
    placed.add(nextId);
    pending.splice(pending.indexOf(nextId), 1);
  }
  for (const id of pending) result.push(byProducer.get(id)!);
  return result;
}
