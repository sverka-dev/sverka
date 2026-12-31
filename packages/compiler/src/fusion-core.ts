// Target-generic fusion core: the validation and ordering mechanics job
// fusion needs in every target. The github and gitlab targets differ in
// job shape and lowering semantics (bootstrap strip vs hook folding);
// what they share is the graph logic — producer reachability, stable
// comparison, topological member ordering, and critical-prop uniformity.
// Extracted per #452 after the duplication gate flagged the pair.

import type { StepDefinition } from "@sverka/workflow";

/** All transitive producers of a step, iteratively so deep pipelines do
 * not depend on call-stack depth. Reverse push order keeps the pop order
 * matching a recursive depth-first traversal — diagnostics keep
 * identifying the same step. */
export function transitiveProducers(
  start: string,
  steps: readonly StepDefinition[],
): ReadonlySet<string> {
  const byId = new Map(steps.map((s) => [s.id, s]));
  const out = new Set<string>();
  const startStep = byId.get(start);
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

/** Recursively sort object keys so structurally equal values serialize
 * identically regardless of key insertion order. */
export function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        // code-unit comparison, not localeCompare: locale collation is
        // environment-dependent and can collate distinct keys as equal,
        // which would make canonicalization order unstable
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => [k, sortKeysDeep(v)]),
    );
  }
  return value;
}

/** Key-order-insensitive canonical serialization for uniformity
 * comparisons — two values that differ only in key order produce the
 * same string. */
export function stableJson(value: unknown): string {
  return JSON.stringify(sortKeysDeep(value));
}

/** Order group members so dependencies land before their dependents.
 * Members lower in pipeline order and arrive in that same order, so the
 * step zip is positional; a length mismatch (a stale jobIdMap) leaves
 * the order untouched rather than inventing one. Cycles are impossible
 * in a valid DAG; leftover members append in input order. */
export function topoOrderMembers<T extends { id: string }>(
  members: readonly T[],
  steps: readonly StepDefinition[],
  jobIdMap: ReadonlyMap<string, string>,
): readonly T[] {
  if (members.length === 0) return members;
  const groupStepIds = steps
    .filter((s) => jobIdMap.get(s.id) === members[0]!.id)
    .map((s) => s.id);
  if (groupStepIds.length !== members.length) {
    return members;
  }
  const byProducer = new Map<string, T>();
  groupStepIds.forEach((id, i) => byProducer.set(id, members[i]!));

  const stepById = new Map(steps.map((s) => [s.id, s]));
  const groupSet = new Set(groupStepIds);
  const result: T[] = [];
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
    if (nextId === undefined) break;
    result.push(byProducer.get(nextId)!);
    placed.add(nextId);
    pending.splice(pending.indexOf(nextId), 1);
  }
  for (const id of pending) result.push(byProducer.get(id)!);
  return result;
}

/** Assert every member agrees on the fusion-critical job-level props:
 * a fusion collapses them onto the first member, so divergence would
 * silently drop a protection the later member relied on. Comparison is
 * key-order insensitive — ordering noise in authored objects is not
 * semantic divergence. Targets own their prop lists and error types. */
export function assertUniformCriticalProps<T extends { id: string }>(
  members: readonly T[],
  criticalProps: readonly (keyof T & string)[],
  makeError: (message: string) => Error,
): void {
  if (members.length === 0) return;
  const first = members[0]!;
  for (const prop of criticalProps) {
    const reference = stableJson(first[prop] ?? null);
    for (const member of members.slice(1)) {
      if (stableJson(member[prop] ?? null) !== reference) {
        throw makeError(
          `job group '${first.id}' members disagree on '${prop}' — fusing them would silently apply one member's ${prop} to all; split the group or align the members`,
        );
      }
    }
  }
}
