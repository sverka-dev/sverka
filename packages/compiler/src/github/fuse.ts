// Job fusion for the GitHub target: steps carrying a shared `job` group
// hint are compiled into one CI job instead of the one-job-per-step
// default. The fusion is a post-pass over per-step lowered jobs — each
// member is lowered with the final (shared) job id, so needs translation,
// gates, and mentions stay consistent; this pass only concatenates the
// member jobs into one.

import type { StepDefinition } from "@sverka/workflow";
import { assertUniformGroupReachability as sharedAssertUniformGroupReachability } from "../group-hints.js";
import { GithubTargetError } from "./errors.js";
import type { GithubJob, GithubStep } from "./types.js";

/**
 * Fuse jobs that share an id (because their steps carry the same `job`
 * hint) into single jobs. Jobs with unique ids pass through unchanged,
 * preserving first-appearance order of job ids.
 */
export function fuseGroupedJobs(
  jobs: readonly GithubJob[],
  steps: readonly StepDefinition[],
  jobIdMap: ReadonlyMap<string, string>,
  bootstrapPrefixLen = 0,
): readonly GithubJob[] {
  const counts = new Map<string, number>();
  for (const job of jobs) {
    counts.set(job.id, (counts.get(job.id) ?? 0) + 1);
  }
  if ([...counts.values()].every((n) => n === 1)) {
    return [...jobs];
  }

  validateGroupedSteps(steps);

  const result: GithubJob[] = [];
  const seen = new Set<string>();
  for (const job of jobs) {
    if (seen.has(job.id)) continue;
    seen.add(job.id);
    const members = jobs.filter((j) => j.id === job.id);
    if (members.length === 1) {
      result.push(job);
      continue;
    }
    result.push(mergeMembers(members, steps, jobIdMap, bootstrapPrefixLen));
  }
  return result;
}

/** Steps eligible for fusion must be plain shell steps: matrix legs,
 * agent ops, and exportOutput job-output wiring all assume one step per
 * job and have no meaningful in-job semantics yet. Value dependencies
 * between group members are invalid for the same reason (`needs.self`
 * cannot resolve). Fail loud instead of compiling a broken workflow. */
/** Canonicalize a cache spec the way lowering interprets it, so specs
 * that produce identical cache steps compare equal: an omitted policy is
 * pull-push, and an empty restoreKeys list emits nothing. */
function normalizeCache(cache: StepDefinition["cache"]): unknown {
  if (cache === undefined) return null;
  return {
    paths: cache.paths,
    key: cache.key,
    policy: cache.policy ?? "pull-push",
    ...(cache.restoreKeys !== undefined && cache.restoreKeys.length > 0
      ? { restoreKeys: cache.restoreKeys }
      : {}),
  };
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableJson).join(",")}]`;
  }
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value);
}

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
    // Cache specs must match across the group: the cache step inserts
    // into the bootstrap prefix, so divergent members produce different
    // prefix shapes and the shared-bootstrap strip misaligns — setup
    // steps would duplicate, with duplicate step ids breaking the
    // workflow. Per-member caches inside one job are not yet supported.
    const cacheKeys = new Set(
      members.map((m) => stableJson(normalizeCache(m.cache))),
    );
    if (cacheKeys.size > 1) {
      throw new GithubTargetError(
        `job group '${group}' members diverge on cache — a cache spec shapes the bootstrap prefix and divergent prefixes cannot fuse; align the members or split the group`,
        "UNSUPPORTED_FEATURE",
      );
    }
    const memberIds = new Set(members.map((m) => m.id));
    for (const member of members) {
      if (member.matrix !== undefined) {
        throw new GithubTargetError(
          `step '${member.id}' in job group '${group}' uses matrix — matrix steps cannot share a job`,
          "UNSUPPORTED_FEATURE",
        );
      }
      // A step condition lowers to a job-level `if` — inside one job it
      // cannot govern individual steps: GitHub skips same-job steps after
      // a failure unless each carries its own `if`, and reference or
      // expression gates have no step-level representation either, so
      // fusion would silently change semantics for any conditioned member.
      if (member.condition !== undefined) {
        throw new GithubTargetError(
          `step '${member.id}' in job group '${group}' uses a condition — inside one job it cannot gate individual steps; split the group`,
          "UNSUPPORTED_FEATURE",
        );
      }
      if (member.call !== undefined) {
        throw new GithubTargetError(
          `step '${member.id}' in job group '${group}' is a pipeline call — a reusable-workflow job cannot carry sibling steps; split the group`,
          "UNSUPPORTED_FEATURE",
        );
      }
      // component calls lower to a bare `uses` step — lowering never
      // inserts the cache action for them, so a cached component member
      // would have a shorter prefix than the strip bound assumes and its
      // call would be silently dropped
      if (member.component !== undefined && member.cache !== undefined) {
        throw new GithubTargetError(
          `step '${member.id}' in job group '${group}' is a component call with a cache — component lowering does not insert cache actions, so the bootstrap strip cannot align; drop the cache or split the group`,
          "UNSUPPORTED_FEATURE",
        );
      }
      for (const op of member.operations) {
        if (op.kind === "agent" || op.kind === "exportOutput") {
          throw new GithubTargetError(
            `step '${member.id}' in job group '${group}' uses ${op.kind} operations — these cannot share a job yet; split the group`,
            "UNSUPPORTED_FEATURE",
          );
        }
      }
      for (const dep of member.dependencies) {
        if (dep.kind === "value" && memberIds.has(dep.producer)) {
          throw new GithubTargetError(
            `step '${member.id}' in job group '${group}' has a value dependency on group member '${dep.producer}' — value outputs cannot cross steps inside one job; use artifacts or split the group`,
            "UNSUPPORTED_FEATURE",
          );
        }
        // A member depending on an external step that itself (transitively)
        // depends on a group member creates a cycle after fusion: the fused
        // job needs the external job, which needs the fused job.
        if (!memberIds.has(dep.producer)) {
          const reaching = transitiveProducers(dep.producer, steps);
          const hit = [...reaching].find((id) => memberIds.has(id));
          if (hit !== undefined) {
            throw new GithubTargetError(
              `step '${member.id}' in job group '${group}' depends on '${dep.producer}', which transitively depends on group member '${hit}' — fusion would create a circular needs; split the group`,
              "UNSUPPORTED_FEATURE",
            );
          }
        }
      }
    }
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
 * member. Any divergence is a compile error: keeping the first member's
 * value can drop a protection (an environment approval gate, a restrictive
 * `if`, least-privilege permissions) the later member relied on. */
const FUSION_CRITICAL_PROPS = [
  "environment",
  "permissions",
  "if",
  "services",
  "container",
  "runsOn",
  "timeoutMinutes",
  "concurrency",
] as const;

/**
 * Validate that members of each job group are reached by the same set of
 * entries — thin wrapper over the shared implementation binding the
 * github error type.
 */
export function assertUniformGroupReachability(
  entries: readonly { id: string; roots: readonly string[] }[],
  pipeline: import("@sverka/workflow").PipelineDefinition,
  steps: readonly StepDefinition[],
): void {
  sharedAssertUniformGroupReachability(entries, pipeline, steps, (message) => {
    throw new GithubTargetError(message, "UNSUPPORTED_FEATURE");
  });
}

function assertMergeable(members: readonly GithubJob[]): void {
  const first = members[0]!;
  for (const prop of FUSION_CRITICAL_PROPS) {
    const reference = JSON.stringify(first[prop] ?? null);
    for (const member of members.slice(1)) {
      if (JSON.stringify(member[prop] ?? null) !== reference) {
        throw new GithubTargetError(
          `job group '${first.id}' members disagree on '${prop}' — fusing them would silently apply one member's ${prop} to all; split the group or align the members`,
          "UNSUPPORTED_FEATURE",
        );
      }
    }
  }
}

function mergeMembers(
  members: readonly GithubJob[],
  steps: readonly StepDefinition[],
  jobIdMap: ReadonlyMap<string, string>,
  bootstrapPrefixLen: number,
): GithubJob {
  assertMergeable(members);
  const ordered = topoOrder(members, steps, jobIdMap);
  const first = ordered[0]!;

  const mergedSteps: GithubStep[] = [...first.steps];
  for (const member of ordered.slice(1)) {
    mergedSteps.push(
      ...stripSharedBootstrap(
        member.steps,
        first.steps,
        effectivePrefixLen(ordered, steps, jobIdMap, bootstrapPrefixLen),
      ),
    );
  }

  const needs = [
    ...new Set(ordered.flatMap((m) => m.needs).filter((n) => n !== first.id)),
  ];

  const outputs: Record<string, string> = {};
  for (const member of ordered) {
    Object.assign(outputs, member.outputs);
  }

  const withoutInternalDownloads = dropInternalDownloads(mergedSteps);

  return {
    ...first,
    needs,
    steps: withoutInternalDownloads,
    ...(Object.keys(outputs).length > 0 ? { outputs } : {}),
  };
}

/** Order group members so producers precede their consumers. Members with
 * no internal dependency relation keep their original relative order. */
function topoOrder(
  members: readonly GithubJob[],
  steps: readonly StepDefinition[],
  jobIdMap: ReadonlyMap<string, string>,
): readonly GithubJob[] {
  const groupStepIds = steps
    .filter((s) => jobIdMap.get(s.id) === members[0]!.id)
    .map((s) => s.id);
  // Steps lower in pipeline order, members arrive in that same order — zip.
  if (groupStepIds.length !== members.length) {
    return members;
  }
  const byProducer = new Map<string, GithubJob>();
  groupStepIds.forEach((id, i) => byProducer.set(id, members[i]!));

  const stepById = new Map(steps.map((s) => [s.id, s]));
  const groupSet = new Set(groupStepIds);
  const result: GithubJob[] = [];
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

/** Bootstrap steps (checkout, toolchain setup, dependency install) are
 * deterministic per pipeline config, so every member's job starts with the
 * same prefix of exactly `prefixLen` steps. Strip at most that many leading
 * steps, while they exactly match the first member's at the same position —
 * the bound matters: without it, identical authored commands at the
 * boundary would be silently dropped from the later member. */
/** The configured prefix length counts checkout and setup steps but not
 * the cache action, which lowering inserts at index 1 (right after the
 * first step) when member steps carry a cache spec. Detecting the slot
 * by scanning the lowered steps would miscount cache actions authored
 * in `config.setup` — those are already inside the configured length —
 * so derive it from the step definitions instead: cache specs are
 * uniform within a group (divergence is a compile error), hence one
 * inserted slot extends every member's prefix by exactly one. */
function effectivePrefixLen(
  members: readonly GithubJob[],
  steps: readonly StepDefinition[],
  jobIdMap: ReadonlyMap<string, string>,
  configured: number,
): number {
  if (configured === 0) return 0;
  const jobId = members[0]!.id;
  const hasCache = steps.some(
    (s) => jobIdMap.get(s.id) === jobId && s.cache !== undefined,
  );
  return configured + (hasCache ? 1 : 0);
}

function stripSharedBootstrap(
  memberSteps: readonly GithubStep[],
  firstSteps: readonly GithubStep[],
  prefixLen: number,
): readonly GithubStep[] {
  let strip = 0;
  while (
    strip < prefixLen &&
    strip < memberSteps.length &&
    strip < firstSteps.length &&
    JSON.stringify(memberSteps[strip]) === JSON.stringify(firstSteps[strip])
  ) {
    strip++;
  }
  return [...memberSteps.slice(strip)];
}

/** An artifact produced and consumed inside one job needs no download —
 * the file is already on disk. Uploads are kept: external consumers or
 * debugging may still need them. */
function dropInternalDownloads(
  steps: readonly GithubStep[],
): readonly GithubStep[] {
  const uploads = new Map<string, unknown>();
  for (const step of steps) {
    if (step.uses?.startsWith("actions/upload-artifact@")) {
      const name = step.with?.["name"];
      if (typeof name === "string") uploads.set(name, step.with?.["path"]);
    }
  }
  return steps.filter((step) => {
    if (!step.uses?.startsWith("actions/download-artifact@")) return true;
    const name = step.with?.["name"];
    if (typeof name !== "string" || !uploads.has(name)) return true;
    // The producer's files sit at the upload source path. The download
    // materializes them at the consumer's destination path — drop the
    // download only when both paths agree, otherwise the consumer would
    // look where nothing was ever written.
    return uploads.get(name) !== step.with?.["path"];
  });
}
