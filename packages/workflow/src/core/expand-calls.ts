// expandPipelineCalls — flatten call steps into inline callee steps (F-31).
// Pure graph transform: Definition Graph call steps → flat StepDefinition[].
// Used by the planner (for the native engine) and the GitLab target (v1 inlining).
//
// Namespacing: callee step `deploy/deploy` called from `ci/deploy-staging`
// becomes `ci/deploy-staging/deploy`. Callee-internal refs are rewritten to
// namespaced ids. The call step's dependsOn/condition propagate to the
// callee's root steps. Downstream caller StepRefs pointing at the call step's
// outputs are rewritten to the callee's producing steps.

import type {
  DefinitionGraph,
  PipelineDefinition,
  StepDefinition,
  OperationDefinition,
  Dependency,
} from "./graph.js";
import type {
  Reference,
  InputLiteral,
  Expression,
  StatusCondition,
  Condition,
} from "../cdk/index.js";
import { resolveStepId } from "./validate.js";
import { SynthesisError } from "./errors.js";

/**
 * Expand all pipeline-call steps in the given step list into inline callee
 * steps. Returns a flat StepDefinition[] with no call steps.
 *
 * @param graph The full Definition Graph (used to look up callee pipelines).
 * @param steps The reachable steps to expand (typically from bindRunPlan).
 */
export function expandPipelineCalls(
  graph: DefinitionGraph,
  steps: readonly StepDefinition[],
): readonly StepDefinition[] {
  const byId = new Map(graph.project.pipelines.map((p) => [p.id, p]));

  // Phase 1: Expand all call steps recursively, building a global refRewrite
  // map that maps (callStepId, outputName) → (expandedProducerId, outputName).
  // This lets us rewrite downstream caller StepRefs that pointed at call step
  // outputs to point at the callee's actual producing steps.
  const refRewrite = new Map<string, { producer: string; output: string }>();
  const expanded = expandAll(steps, byId, new Map(), refRewrite);

  // Phase 2: Rewrite remaining non-call steps' StepRefs using refRewrite.
  return expanded.map((s) => rewriteCallOutputRefs(s, refRewrite));
}

/**
 * Recursively expand call steps. `idMap` tracks callee step id → namespaced
 * id for the current expansion chain (handles nested calls).
 * `refRewrite` accumulates output mappings for phase 2.
 */
function expandAll(
  steps: readonly StepDefinition[],
  byId: Map<string, PipelineDefinition>,
  idMap: Map<string, string>,
  refRewrite: Map<string, { producer: string; output: string }>,
): readonly StepDefinition[] {
  const result: StepDefinition[] = [];

  for (const step of steps) {
    if (!step.call) {
      result.push(rewriteInternalRefs(step, idMap));
      continue;
    }
    const expanded = expandCallStep(step, byId, idMap, refRewrite);
    result.push(...expanded);
  }

  return result;
}

/**
 * Materialize callee defaults for inputs that have no explicit binding.
 * This ensures the callee receives its default values during expansion.
 */
function materializeEffectiveBindings(
  bindings: Readonly<Record<string, Reference | InputLiteral>>,
  callee: PipelineDefinition,
): Record<string, Reference | InputLiteral> {
  const effectiveBindings: Record<string, Reference | InputLiteral> = {
    ...bindings,
  };
  for (const [name, input] of Object.entries(callee.inputs)) {
    if (
      effectiveBindings[name] === undefined &&
      input.default !== undefined &&
      !input.secret
    ) {
      effectiveBindings[name] = input.default as InputLiteral;
    }
  }
  return effectiveBindings;
}

/**
 * Build a local idMap mapping callee step ids to namespaced ids.
 */
function buildLocalIdMap(
  callee: PipelineDefinition,
  prefix: string,
  parentIdMap: Map<string, string>,
): Map<string, string> {
  const localIdMap = new Map<string, string>(parentIdMap);
  for (const calleeStep of callee.steps) {
    const localName = calleeStep.id.split("/").pop()!;
    localIdMap.set(calleeStep.id, `${prefix}/${localName}`);
  }
  return localIdMap;
}

/**
 * Register output rewrites: call step output name → callee producing step.
 * After expansion, refs to (callStep.id, outputName) should point to
 * (namespaced callee producer id, outputName).
 */
function registerOutputRewrites(
  callee: PipelineDefinition,
  prefix: string,
  localIdMap: Map<string, string>,
  refRewrite: Map<string, { producer: string; output: string }>,
): void {
  for (const out of callee.outputs) {
    const namespacedProducer = localIdMap.get(out.stepId) ?? out.stepId;
    refRewrite.set(`${prefix}:${out.name}`, {
      producer: namespacedProducer,
      output: out.name,
    });
  }
}

/**
 * Determine callee root steps (no internal deps) — they inherit call step's
 * dependsOn/condition.
 */
function findCalleeRoots(callee: PipelineDefinition): Set<string> {
  const calleeStepIds = new Set(callee.steps.map((s) => s.id));
  return new Set(
    callee.steps
      .filter((s) =>
        s.dependencies.every((d) => !calleeStepIds.has(d.producer)),
      )
      .map((s) => s.id),
  );
}

/**
 * Expand a single call step into the callee's steps, namespaced under the
 * call step's id. Registers output rewrites in refRewrite.
 */
function expandCallStep(
  callStep: StepDefinition,
  byId: Map<string, PipelineDefinition>,
  parentIdMap: Map<string, string>,
  refRewrite: Map<string, { producer: string; output: string }>,
): readonly StepDefinition[] {
  const callee = byId.get(callStep.call!.callee);
  if (!callee) return [callStep]; // shouldn't happen post-validation

  // Use the namespaced id as prefix (handles nested calls where the call
  // step's original id has been rewritten by the parent idMap).
  const prefix = parentIdMap.get(callStep.id) ?? callStep.id;
  const effectiveBindings = materializeEffectiveBindings(
    callStep.call!.inputs,
    callee,
  );
  const localIdMap = buildLocalIdMap(callee, prefix, parentIdMap);
  registerOutputRewrites(callee, prefix, localIdMap, refRewrite);
  const rootIds = findCalleeRoots(callee);

  // Expand callee steps recursively (for nested calls).
  const expandedCalleeSteps = expandAll(
    callee.steps,
    byId,
    localIdMap,
    refRewrite,
  );

  // Apply input bindings + propagate call step deps/condition to roots.
  // The caller's pipeline id is the first segment of the call step's id
  // (e.g. "ci" from "ci/deploy-staging"), used to resolve caller StepRefs.
  const callerPipelineId = callStep.id.split("/")[0]!;

  return expandedCalleeSteps.map((s) => {
    const originalCalleeId = reverseLookup(localIdMap, s.id);
    const isRoot =
      originalCalleeId !== undefined && rootIds.has(originalCalleeId);

    let rewritten = substituteInputBindings(
      s,
      effectiveBindings,
      localIdMap,
      callerPipelineId,
    );

    if (isRoot) {
      rewritten = addCallStepDeps(rewritten, callStep);
      if (callStep.condition !== undefined) {
        rewritten = { ...rewritten, condition: callStep.condition };
      }
    }

    return rewritten;
  });
}

function reverseLookup(
  idMap: Map<string, string>,
  expandedId: string,
): string | undefined {
  for (const [orig, expanded] of idMap) {
    if (expanded === expandedId) return orig;
  }
  return undefined;
}

/**
 * Rewrite callee-internal StepRefs, dependsOn, importArtifact.from, condition
 * using idMap (callee-internal ids → namespaced ids).
 */
function rewriteInternalRefs(
  step: StepDefinition,
  idMap: Map<string, string>,
): StepDefinition {
  if (idMap.size === 0) return step;
  const rewriteId = (id: string): string => idMap.get(id) ?? id;

  // Rewrite the step's own id.
  const newId = rewriteId(step.id);

  const inputs: Reference[] = step.inputs.map((ref) =>
    ref.kind === "step"
      ? ({ ...ref, step: rewriteId(ref.step) } as Reference)
      : ref,
  );

  const dependencies: Dependency[] = step.dependencies.map((d) => ({
    ...d,
    producer: rewriteId(d.producer),
  }));

  const operations: OperationDefinition[] = step.operations.map((op) =>
    op.kind === "importArtifact" ? { ...op, from: rewriteId(op.from) } : op,
  );

  const condition =
    step.condition?.kind === "step"
      ? ({
          ...step.condition,
          step: rewriteId(step.condition.step),
        } as Reference)
      : step.condition;

  // The job-group hint namespaces with the step: a group is one CI job,
  // and fusing across a call boundary would merge steps of different
  // pipelines into one job. Namespaced members of one callee expansion
  // share the call step's entry reachability, so groups stay uniform
  // by construction.
  if (
    step.job !== undefined &&
    newId !== step.id &&
    step.job.includes("/")
  ) {
    throw new SynthesisError(
      "INVALID_JOB_GROUP",
      `step '${step.id}' job group '${step.job}' contains '/' — the separator is reserved for call-path namespacing; pick a hint without slashes`,
      step.id,
    );
  }
  const namespacedJob =
    step.job !== undefined && newId !== step.id
      ? `${newId.split("/").slice(0, -1).join("/")}/${step.job}`
      : step.job;

  return {
    ...step,
    id: newId,
    inputs,
    dependencies,
    operations,
    ...(condition !== step.condition ? { condition } : {}),
    ...(namespacedJob !== step.job ? { job: namespacedJob } : {}),
  };
}

/**
 * Substitute callee `inputs.X` context refs with the caller's bound values.
 * - Literal → drop the ref (literal baked in at operation level) AND rewrite
 *   `${inputs.X}` placeholders in shell commands to the literal value.
 * - Reference → replace with the bound Reference, resolving caller StepRefs
 *   to pipeline-prefixed ids and rewriting callee-internal refs via idMap.
 */
function substituteInputBindings(
  step: StepDefinition,
  bindings: Readonly<Record<string, Reference | InputLiteral>>,
  idMap: Map<string, string>,
  callerPipelineId: string,
): StepDefinition {
  const inputs = substituteStepInputs(step, bindings, idMap, callerPipelineId);
  const condition = substituteStepCondition(
    step,
    bindings,
    idMap,
    callerPipelineId,
  );
  const operations = substituteCommandBindings(step.operations, bindings);
  // Destructure to drop the original condition so that truthy-literal bindings
  // (where substituteStepCondition returns undefined) clear the condition
  // instead of preserving a stale inputs.* reference.
  const { condition: _originalCondition, ...rest } = step;
  return {
    ...rest,
    inputs,
    operations,
    ...(condition !== undefined ? { condition } : {}),
  };
}

/** The placeholder prefix a shell command may carry. */
const INPUT_PLACEHOLDER = "${inputs.";

/**
 * Rewrite `${inputs.X}` placeholders to the literal bound value.
 * Reference bindings are left for the target lowering to translate.
 *
 * A scan, not a regex: the obvious pattern (`\$\{inputs\.([^}]+)\}`)
 * backtracks quadratically over a command that nests placeholders — the
 * input is user-authored, so a 0.5MB command took ~37s (CodeQL
 * js/polynomial-redos, alert #118). The scan keeps the old semantics
 * exactly: the field ends at the first `}` and may contain any other
 * character.
 */
function substituteInputPlaceholders(
  command: string,
  bindings: Readonly<Record<string, Reference | InputLiteral>>,
): string {
  let out = "";
  let i = 0;
  for (;;) {
    const start = command.indexOf(INPUT_PLACEHOLDER, i);
    if (start === -1) {
      out += command.slice(i);
      return out;
    }
    const fieldStart = start + INPUT_PLACEHOLDER.length;
    const end = command.indexOf("}", fieldStart);
    // No closing brace left → no later placeholder can exist either.
    if (end === -1) {
      out += command.slice(i);
      return out;
    }
    // An empty field is not a placeholder → skip it and keep looking.
    if (end === fieldStart) {
      out += command.slice(i, fieldStart);
      i = fieldStart;
      continue;
    }
    const field = command.slice(fieldStart, end);
    const binding = bindings[field];
    out += command.slice(i, start);
    if (
      binding === undefined ||
      (typeof binding === "object" && binding !== null)
    ) {
      // Unbound or a reference → keep the placeholder for the lowering.
      out += command.slice(start, end + 1);
    } else {
      out += String(binding);
    }
    i = end + 1;
  }
}

/**
 * Rewrite `${inputs.X}` placeholders in shell command operations to the
 * literal bound value. Reference bindings are left for the target lowering
 * to translate.
 */
function substituteCommandBindings(
  operations: readonly OperationDefinition[],
  bindings: Readonly<Record<string, Reference | InputLiteral>>,
): readonly OperationDefinition[] {
  return operations.map((op) => {
    if (op.kind !== "shell") return op;
    return {
      ...op,
      command: substituteInputPlaceholders(op.command, bindings),
    };
  });
}

/**
 * Resolve a caller binding Reference to a pipeline-prefixed, idMap-rewritten
 * Reference. Caller StepRefs are resolved to pipeline-prefixed ids and then
 * rewritten via idMap (for nested calls where the ref may have been namespaced).
 */
function resolveBinding(
  binding: Reference,
  idMap: Map<string, string>,
  callerPipelineId: string,
): Reference {
  if (binding.kind === "step") {
    const resolved = resolveStepId(callerPipelineId, binding.step);
    return { ...binding, step: idMap.get(resolved) ?? resolved };
  }
  return binding;
}

/**
 * Convert a binding value into a resolved Reference, or `undefined` when the
 * binding is a literal (literals are baked in at the operation level, so the
 * ref is dropped).
 */
function bindingToReference(
  binding: Reference | InputLiteral,
  idMap: Map<string, string>,
  callerPipelineId: string,
): Reference | undefined {
  if (
    typeof binding === "object" &&
    binding !== null &&
    !Array.isArray(binding)
  ) {
    return resolveBinding(binding as Reference, idMap, callerPipelineId);
  }
  return undefined;
}

/** Substitute callee `inputs.X` context refs in `step.inputs`. */
function substituteStepInputs(
  step: StepDefinition,
  bindings: Readonly<Record<string, Reference | InputLiteral>>,
  idMap: Map<string, string>,
  callerPipelineId: string,
): Reference[] {
  const inputs: Reference[] = [];
  for (const ref of step.inputs) {
    if (ref.kind === "context" && ref.namespace === "inputs") {
      const binding = bindings[ref.field];
      if (binding !== undefined) {
        const resolved = bindingToReference(binding, idMap, callerPipelineId);
        if (resolved !== undefined) {
          inputs.push(resolved);
        }
        continue; // literal → drop ref
      }
    }
    inputs.push(ref);
  }
  return inputs;
}

/** Substitute a callee `inputs.X` context ref in `step.condition`. */
function substituteStepCondition(
  step: StepDefinition,
  bindings: Readonly<Record<string, Reference | InputLiteral>>,
  idMap: Map<string, string>,
  callerPipelineId: string,
): Reference | Expression | StatusCondition | undefined {
  const condition = step.condition;
  if (condition?.kind === "context" && condition.namespace === "inputs") {
    const binding = bindings[condition.field];
    if (binding !== undefined) {
      const resolved = bindingToReference(binding, idMap, callerPipelineId);
      // Preserve falsy literals (e.g. `false`) as a non-runnable condition
      // rather than clearing it and making the step unconditional.
      if (resolved !== undefined) return resolved;
      if (binding === false) return { kind: "status", status: "never" };
      return undefined;
    }
  }
  return condition;
}

/**
 * Add the call step's dependencies to a root callee step as control deps.
 * Call step dependencies are caller-side ids; they are NOT rewritten through
 * idMap because they refer to caller steps, not callee-internal steps.
 */
function addCallStepDeps(
  rootStep: StepDefinition,
  callStep: StepDefinition,
): StepDefinition {
  const existingProducers = new Set(
    rootStep.dependencies.map((d) => d.producer),
  );
  const newDeps: Dependency[] = [...rootStep.dependencies];
  for (const dep of callStep.dependencies) {
    if (!existingProducers.has(dep.producer)) {
      newDeps.push(dep);
      existingProducers.add(dep.producer);
    }
  }
  return { ...rootStep, dependencies: newDeps };
}

/**
 * Phase 2: Rewrite StepRefs that pointed at a call step's outputs to point
 * at the callee's actual producing steps (now namespaced).
 */
function rewriteCallOutputRefs(
  step: StepDefinition,
  refRewrite: Map<string, { producer: string; output: string }>,
): StepDefinition {
  if (refRewrite.size === 0) return step;

  const rewriteRef = (ref: Condition): Condition => {
    if (ref.kind !== "step") return ref;
    const key = `${ref.step}:${ref.output}`;
    const target = refRewrite.get(key);
    if (!target) return ref;
    return { ...ref, step: target.producer, output: target.output };
  };

  const inputs: Reference[] = step.inputs.map(rewriteRef) as Reference[];

  const dependencies: Dependency[] = step.dependencies.map((d) => {
    if (d.kind === "control") return d;
    const key = `${d.producer}:${d.output}`;
    const target = refRewrite.get(key);
    if (!target) return d;
    return { ...d, producer: target.producer, output: target.output };
  });

  const operations: OperationDefinition[] = step.operations.map((op) => {
    if (op.kind !== "importArtifact") return op;
    const key = `${op.from}:${op.output}`;
    const target = refRewrite.get(key);
    if (!target) return op;
    return { ...op, from: target.producer, output: target.output };
  });

  const condition =
    step.condition !== undefined ? rewriteRef(step.condition) : undefined;

  return {
    ...step,
    inputs,
    dependencies,
    operations,
    ...(condition !== undefined ? { condition } : {}),
  };
}
