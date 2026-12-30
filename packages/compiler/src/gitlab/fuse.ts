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
    result.push(mergeMembers(members, steps, jobIdMap));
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
    const memberIds = new Set(members.map((m) => m.id));
    for (const member of members) {
      if (member.matrix !== undefined) {
        throw new GitlabTargetError(
          `step '${member.id}' in job group '${group}' uses matrix — matrix steps cannot share a job`,
          "LOWER_FAILED",
        );
      }
      if (member.call !== undefined) {
        throw new GitlabTargetError(
          `step '${member.id}' in job group '${group}' is a pipeline call — a trigger job cannot carry sibling script lines; split the group`,
          "LOWER_FAILED",
        );
      }
      for (const op of member.operations) {
        if (op.kind === "agent" || op.kind === "exportOutput") {
          throw new GitlabTargetError(
            `step '${member.id}' in job group '${group}' uses ${op.kind} operations — these cannot share a job yet; split the group`,
            "LOWER_FAILED",
          );
        }
      }
      if (member.condition !== undefined) {
        throw new GitlabTargetError(
          `step '${member.id}' in job group '${group}' uses a condition — inside one job it cannot gate individual script lines; split the group`,
          "LOWER_FAILED",
        );
      }
      for (const dep of member.dependencies) {
        if (dep.kind === "value" && memberIds.has(dep.producer)) {
          throw new GitlabTargetError(
            `step '${member.id}' in job group '${group}' has a value dependency on group member '${dep.producer}' — value outputs cannot cross steps inside one job; use artifacts or split the group`,
            "LOWER_FAILED",
          );
        }
        if (!memberIds.has(dep.producer)) {
          const reaching = transitiveProducers(dep.producer, steps);
          const hit = [...reaching].find((id) => memberIds.has(id));
          if (hit !== undefined) {
            throw new GitlabTargetError(
              `step '${member.id}' in job group '${group}' depends on '${dep.producer}', which transitively depends on group member '${hit}' — fusion would create a circular needs; split the group`,
              "LOWER_FAILED",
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
  const walk = (id: string): void => {
    if (out.has(id)) return;
    out.add(id);
    const step = byId.get(id);
    if (!step) return;
    for (const dep of step.dependencies) walk(dep.producer);
  };
  const startStep = byId.get(start);
  if (startStep) {
    for (const dep of startStep.dependencies) walk(dep.producer);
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
] as const;

function assertMergeable(members: readonly GitlabJob[]): void {
  const first = members[0]!;
  for (const prop of FUSION_CRITICAL_PROPS) {
    const reference = JSON.stringify(first[prop] ?? null);
    for (const member of members.slice(1)) {
      if (JSON.stringify(member[prop] ?? null) !== reference) {
        throw new GitlabTargetError(
          `job group '${first.id}' members disagree on '${prop}' — fusing them would silently apply one member's ${prop} to all; split the group or align the members`,
          "LOWER_FAILED",
        );
      }
    }
  }
}

function mergeMembers(
  members: readonly GitlabJob[],
  steps: readonly StepDefinition[],
  jobIdMap: ReadonlyMap<string, string>,
): GitlabJob {
  assertMergeable(members);
  const ordered = topoOrder(members, steps, jobIdMap);
  const first = ordered[0]!;

  const script = ordered.flatMap((m) => [...m.script]);
  const beforeScript = ordered.flatMap((m) => [...(m.beforeScript ?? [])]);
  const afterScript = ordered.flatMap((m) => [...(m.afterScript ?? [])]);
  const needs = [
    ...new Set(ordered.flatMap((m) => m.needs).filter((n) => n !== first.id)),
  ];
  const variables: Record<string, string> = {};
  for (const member of ordered) {
    Object.assign(variables, member.variables);
  }

  return {
    ...first,
    script,
    needs,
    ...(beforeScript.length > 0 ? { beforeScript } : {}),
    ...(afterScript.length > 0 ? { afterScript } : {}),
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
