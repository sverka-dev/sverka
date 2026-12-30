// Shared group-hint validation for CI targets: members of a job group must
// be reached by the same set of entries — a fused job carries exactly one
// gate/rule set, so divergent reachability would skip required work or run
// it on the wrong events.

import type { PipelineDefinition, StepDefinition } from "@sverka/workflow";

export function assertUniformGroupReachability(
  entries: readonly { id: string; roots: readonly string[] }[],
  pipeline: PipelineDefinition,
  steps: readonly StepDefinition[],
  fail: (message: string) => never,
): void {
  const groups = new Map<string, StepDefinition[]>();
  for (const step of steps) {
    if (step.job === undefined) continue;
    const list = groups.get(step.job) ?? [];
    list.push(step);
    groups.set(step.job, list);
  }
  if (groups.size === 0) return;
  // '/' is reserved for call-path namespacing during pipeline-call
  // expansion: a user hint containing it could collide with a namespaced
  // callee hint and fuse steps across a call boundary.
  for (const group of groups.keys()) {
    if (group.includes("/")) {
      fail(
        `job group '${group}' contains '/' — the separator is reserved for call-path namespacing during pipeline-call expansion; pick a hint without slashes`,
      );
    }
  }
  const reachCache = new Map(
    entries.map((e) => [e.id, reachableStepIds(e.roots, pipeline)]),
  );
  for (const [group, members] of groups) {
    if (members.length < 2) continue;
    const sets = members.map((m) =>
      JSON.stringify(
        entries
          .filter((e) => reachCache.get(e.id)?.has(m.id))
          .map((e) => e.id)
          .sort((x, y) => x.localeCompare(y)),
      ),
    );
    if (new Set(sets).size > 1) {
      fail(
        `job group '${group}' members are reached by different entries — a fused job carries one gate and cannot honor both; split the group or align the entries`,
      );
    }
  }
}

function reachableStepIds(
  roots: readonly string[],
  pipeline: PipelineDefinition,
): ReadonlySet<string> {
  const stepById = new Map(pipeline.steps.map((s) => [s.id, s]));
  const out = new Set<string>();
  // Explicit stack — deep pipelines must not depend on call-stack depth.
  const stack = [...roots].reverse();
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (out.has(id)) continue;
    out.add(id);
    const step = stepById.get(id);
    if (!step) continue;
    for (let i = step.dependencies.length - 1; i >= 0; i--) {
      stack.push(step.dependencies[i]!.producer);
    }
  }
  return out;
}
