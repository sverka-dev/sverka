// Shared helpers for CI target lowering (github/ + gitlab/).
import type { StepDefinition } from "@sverka/workflow";

/**
 * Build a mapping from full step IDs (e.g., "ci/lint") to CI-safe
 * job IDs (e.g., "lint"). If there are collisions, append a suffix.
 *
 * Steps carrying a `job` group hint share one job ID: every member of the
 * group maps to the group's (sanitized, collision-free) name. Steps without
 * a hint keep the one-job-per-step default.
 */
export function buildJobIdMap(
  steps: readonly StepDefinition[],
): Map<string, string> {
  const map = new Map<string, string>();
  const used = new Set<string>();
  const groupIds = new Map<string, string>();

  const unique = (base: string): string => {
    let jobId = base;
    let suffix = 1;
    while (used.has(jobId)) {
      jobId = `${base}-${suffix}`;
      suffix++;
    }
    used.add(jobId);
    return jobId;
  };

  for (const step of steps) {
    if (step.job !== undefined) {
      let groupId = groupIds.get(step.job);
      if (groupId === undefined) {
        groupId = unique(sanitizeJobId(step.job));
        groupIds.set(step.job, groupId);
      }
      map.set(step.id, groupId);
      continue;
    }
    // Use the last segment of the path as the job ID.
    const shortId = step.id.includes("/") ? step.id.split("/").pop()! : step.id;
    map.set(step.id, unique(shortId));
  }

  return map;
}

/**
 * CI job ids must start with a letter or underscore and carry only
 * alphanumerics, dashes, and underscores. The group hint is freeform user
 * input, so coerce it: invalid characters become dashes, a leading digit
 * gets an underscore prefix, and an empty result falls back to a constant.
 */
function sanitizeJobId(hint: string): string {
  let out = hint.replace(/[^A-Za-z0-9_-]/g, "-");
  if (out.length === 0) out = "group";
  if (!/^[A-Za-z_]/.test(out)) out = `_${out}`;
  // `__proto__` is a valid CI job id syntactically but a live object key
  // hazard for emitters that collect jobs on plain objects — mangle it.
  if (out === "__proto__") out = "_proto_";
  return out;
}
