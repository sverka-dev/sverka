// Synthesis: transforms a construct tree into a Definition Graph.
// Spec 05 — §16, §11.3, §11.4. F-31: two-pass for pipeline calls.

import type { Entry, Pipeline, Project, Step } from "../cdk/index.js";
import {
  isAgentStep,
  isChildPipelineStep,
  isComponentStep,
  isDownstreamStep,
  isEntry,
  isPagesStep,
  isPipeline,
  isPipelineCallStep,
  isReleaseStep,
  isShellStep,
  isStep,
} from "../cdk/identity.js";
import type {
  StepRef,
  Reference,
  InputLiteral,
  OutputDeclaration,
} from "../cdk/index.js";
import type {
  DefinitionGraph,
  PipelineDefinition,
  Input,
  EntryDefinition,
  StepDefinition,
  OperationDefinition,
  Dependency,
  OutputDefinition,
  PipelineOutputDefinition,
  PipelineCall,
} from "./graph.js";
import {
  detectCycles,
  validateReferences,
  validateOutputCollisions,
  validateReferenceTypes,
  validateDependencies,
  validateCacheKeys,
  validateRetryPolicy,
  validateNetworkAllowlist,
  validateWriteDeclarations,
  validateCompensation,
  resolveStepId,
} from "./validate.js";
import { validatePipelineCalls } from "./validate-calls.js";
import { SynthesisError } from "./errors.js";

/**
 * Transform a construct tree into a Definition Graph.
 *
 * Three-pass: (1) synthesize all pipelines' steps/entries/outputs without
 * resolving call-step outputs or validating references; (2) resolve call-step
 * outputs from callee pipelines; (3) validate references, types, deps, cycles
 * per pipeline + validate the call graph. This allows callees to be defined
 * after callers and ensures call-step outputs are visible to reference
 * validation.
 */
export function synthesize(project: Project): DefinitionGraph;
export function synthesize(pipeline: Pipeline): DefinitionGraph;
export function synthesize(root: Project | Pipeline): DefinitionGraph;
export function synthesize(root: Project | Pipeline): DefinitionGraph {
  // A bare Pipeline root is legal for single-pipeline configs — its scope is
  // the auto-created default Project.
  const project = isPipeline(root)
    ? (root.node.scope as Project)
    : (root as Project);
  const projectId = project.node.id;
  const pipelines: PipelineDefinition[] = [];

  // Pass 1: synthesize each pipeline's steps/entries/outputs (no validation).
  for (const child of project.node.children) {
    if (!isPipeline(child)) {
      throw new SynthesisError(
        "INVALID_SCOPE",
        `Project can only contain Pipelines, found '${child.node.id}'`,
        projectId,
      );
    }
    pipelines.push(synthesizePipeline(child, projectId));
  }

  // Pass 2: resolve call-step outputs from callee pipelines.
  resolveCallOutputs(pipelines);

  // Pass 3: validate per-pipeline (refs, types, deps, cycles, cache, retry) + call graph.
  for (const pipeline of pipelines) {
    validateOutputCollisions(pipeline.steps);
    validateReferences(pipeline.steps, pipeline.id);
    validateReferenceTypes(pipeline.steps, pipeline.id);
    validateDependencies(pipeline.steps);
    detectCycles(pipeline.steps);
    for (const step of pipeline.steps) {
      validateCacheKeys(step);
      validateRetryPolicy(step);
      validateNetworkAllowlist(step);
      validateWriteDeclarations(step);
      validateCompensation(step);
    }
  }
  validatePipelineCalls(pipelines);

  return {
    project: {
      id: projectId,
      pipelines,
    },
  };
}

function synthesizePipeline(
  pipeline: Pipeline,
  projectId: string,
): PipelineDefinition {
  const pipelineId = pipeline.node.path.slice(projectId.length + 1);
  const steps: StepDefinition[] = [];
  const entries: EntryDefinition[] = [];

  for (const child of pipeline.node.children) {
    if (isStep(child)) {
      steps.push(synthesizeStep(child, pipelineId));
    } else if (isEntry(child)) {
      entries.push(synthesizeEntry(child, pipelineId));
    } else {
      throw new SynthesisError(
        "INVALID_SCOPE",
        `Pipeline '${pipelineId}' can only contain Steps and Entries, found '${child.node.id}'`,
        `${projectId}/${pipelineId}`,
      );
    }
  }

  // Collect pipeline-level outputs from all steps, preserving name + producer.
  const outputs: PipelineOutputDefinition[] = steps.flatMap((s) =>
    s.outputs.map((o) => ({ ...o, stepId: s.id })),
  );
  const inputs: Record<string, Input> = Object.fromEntries(pipeline.inputs);

  return {
    id: pipelineId,
    inputs,
    entries,
    steps,
    outputs,
    ...(pipeline.permissions !== undefined
      ? { permissions: pipeline.permissions }
      : {}),
    ...(pipeline.defaults !== undefined ? { defaults: pipeline.defaults } : {}),
    ...(pipeline.concurrency !== undefined
      ? { concurrency: pipeline.concurrency }
      : {}),
    ...(pipeline.rules.length > 0 ? { rules: pipeline.rules } : {}),
    ...(pipeline.includes.length > 0 ? { includes: pipeline.includes } : {}),
    ...(pipeline.bootstrap !== undefined
      ? { bootstrap: pipeline.bootstrap }
      : {}),
  };
}

function synthesizeStep(step: Step, pipelineId: string): StepDefinition {
  const stepId = `${pipelineId}/${step.node.id}`;
  // Artifact inputs are prerequisites: import them before the step's primary
  // operations so the command sees the materialized files (and compilers emit
  // download steps before run steps). Exports and reports stay last.
  const operations: OperationDefinition[] = [];
  const dependencies: Dependency[] = [];
  const seenDeps = new Set<string>();

  collectImportOperations(step, pipelineId, operations, dependencies, seenDeps);
  operations.push(...collectPrimaryOperations(step));
  collectExportOperations(step, stepId, operations);
  collectControlDeps(step, pipelineId, dependencies, seenDeps);
  collectReportOperations(step, operations);

  const base = buildBaseStep(stepId, step, operations, dependencies);

  // Pipeline-call step: set `call`, emit no shell operations (already empty).
  // Outputs are resolved in pass 2 (resolveCallOutputs).
  if (isPipelineCallStep(step)) {
    // Collect dependencies from StepRef bindings in call inputs.
    collectCallInputDeps(step.callInputs, pipelineId, dependencies, seenDeps);
    const call: PipelineCall = {
      callee: step.callee,
      inputs: buildCallInputs(step.callInputs),
    };
    return { ...base, call };
  }

  // Component step: set `component`, emit no shell operations.
  if (isComponentStep(step)) {
    // Collect dependencies from StepRef bindings in component inputs.
    collectCallInputDeps(
      step.component.inputs as Readonly<
        Record<string, Reference | InputLiteral>
      >,
      pipelineId,
      dependencies,
      seenDeps,
    );
    return { ...base, component: step.component };
  }

  // Child-pipeline step: set `childPipeline`, emit no shell operations.
  if (isChildPipelineStep(step)) {
    return { ...base, childPipeline: step.childPipeline };
  }

  // Downstream step: set `downstream`, emit no shell operations.
  if (isDownstreamStep(step)) {
    // Collect dependencies from StepRef bindings in downstream inputs.
    collectCallInputDeps(
      step.downstream.inputs as Readonly<
        Record<string, Reference | InputLiteral>
      >,
      pipelineId,
      dependencies,
      seenDeps,
    );
    return { ...base, downstream: step.downstream };
  }

  return base;
}

/** Build the primary operation (shell/release/pages) for a step, if any. */
function collectPrimaryOperations(step: Step): OperationDefinition[] {
  if (isShellStep(step)) {
    return [
      {
        kind: "shell",
        command: step.command,
        ...(step.background ? { background: true } : {}),
      },
    ];
  }
  if (isReleaseStep(step)) {
    return [{ kind: "release", ...step.release }];
  }
  if (isPagesStep(step)) {
    return [{ kind: "deployPages", ...step.pages }];
  }
  if (isAgentStep(step)) {
    return [
      {
        kind: "agent",
        engine: step.engine,
        ...(step.model !== undefined ? { model: step.model } : {}),
        prompt: step.prompt,
        ...(step.tools.length > 0 ? { tools: [...step.tools] } : {}),
        ...(step.maxTokens !== undefined ? { maxTokens: step.maxTokens } : {}),
      },
    ];
  }
  return [];
}

/** Build the base `StepDefinition` (without call/component/child/downstream). */
function buildBaseStep(
  stepId: string,
  step: Step,
  operations: OperationDefinition[],
  dependencies: Dependency[],
): StepDefinition {
  const stepOutputs: OutputDefinition[] = [...step.outputs.entries()].map(
    ([name, decl]) => ({ ...decl, name }),
  );
  return {
    id: stepId,
    runtime: step.runtime,
    operations,
    inputs: [...step.inputs],
    outputs: stepOutputs,
    dependencies,
    ...collectStepOptionalFields(step),
  };
}

/**
 * Collect all optional StepDefinition fields from a Step into a partial record.
 * Extracted from buildBaseStep to keep cognitive complexity under the SonarCloud limit.
 */
function collectStepOptionalFields(step: Step): Partial<StepDefinition> {
  const result: Partial<StepDefinition> = {};
  const fields: Array<[keyof StepDefinition, unknown]> = [
    ["timeout", step.timeout],
    ["condition", step.condition],
    ["matrix", step.matrix],
    ["beforeScript", step.beforeScript ? [...step.beforeScript] : undefined],
    ["afterScript", step.afterScript ? [...step.afterScript] : undefined],
    ["continueOnError", step.continueOnError],
    ["retry", step.retry],
    ["interruptible", step.interruptible],
    ["runner", step.runner],
    ["identity", step.identity],
    ["rules", step.rules],
    ["reports", step.reports],
    ["services", step.services],
    ["environment", step.environment],
    ["cache", step.cache],
    ["concurrency", step.concurrency],
    ["delay", step.delay],
    ["permissions", step.permissions],
    ["compensation", step.compensation],
    ["job", step.job],
  ];
  for (const [key, value] of fields) {
    if (value !== undefined) {
      (result as Record<string, unknown>)[key] = value;
    }
  }
  return result;
}

/** Convert a call step's `callInputs` map into a plain record. */
function buildCallInputs(
  callInputs: ReadonlyMap<string, Reference | InputLiteral>,
): Record<string, Reference | InputLiteral> {
  const result: Record<string, Reference | InputLiteral> = {};
  for (const [name, value] of callInputs) {
    result[name] = value;
  }
  return result;
}

/**
 * Pass 2: for each call step, copy the callee pipeline's outputs onto the
 * call step's `outputs` (producer = call step id). This lets downstream
 * caller steps reference callee outputs via the existing StepRef mechanism.
 *
 * Iterates to a fixed point so nested call chains (A calls B calls C)
 * propagate transitively: B's outputs are resolved before A reads them.
 */
function resolveCallOutputs(pipelines: PipelineDefinition[]): void {
  const byId = new Map(pipelines.map((p) => [p.id, p]));

  let changed = true;
  while (changed) {
    changed = false;

    for (let pi = 0; pi < pipelines.length; pi++) {
      const pipeline = pipelines[pi]!;
      const { steps: newSteps, modified } = resolvePipelineCallSteps(
        pipeline,
        byId,
      );

      if (modified) {
        // Recompute pipeline-level outputs from the updated steps so that
        // callers of this pipeline see the resolved call-step outputs.
        const newOutputs = newSteps.flatMap((s) =>
          s.outputs.map((o) => ({ ...o, stepId: s.id })),
        );
        pipelines[pi] = { ...pipeline, steps: newSteps, outputs: newOutputs };
        changed = true;
      }
    }
  }
}

/**
 * Resolve call-step outputs for a single pipeline, returning updated steps
 * and whether any modification occurred.
 */
function resolvePipelineCallSteps(
  pipeline: PipelineDefinition,
  byId: ReadonlyMap<string, PipelineDefinition>,
): { steps: StepDefinition[]; modified: boolean } {
  const newSteps = [...pipeline.steps];
  let modified = false;

  for (let si = 0; si < newSteps.length; si++) {
    const step = newSteps[si]!;
    if (!step.call) continue;
    const callee = byId.get(step.call.callee);
    if (!callee) continue; // UNKNOWN_CALLEE is reported by validatePipelineCalls

    const copiedOutputs = copyCalleeOutputs(callee);
    if (!outputsEqual(step.outputs, copiedOutputs)) {
      newSteps[si] = { ...step, outputs: copiedOutputs };
      modified = true;
    }
  }

  return { steps: newSteps, modified };
}

/**
 * Copy callee's pipeline-level outputs, preserving retention and access metadata.
 */
function copyCalleeOutputs(callee: PipelineDefinition): OutputDefinition[] {
  return callee.outputs.map((o) => ({
    name: o.name,
    type: o.type,
    ...(o.path !== undefined ? { path: o.path } : {}),
    ...(o.description !== undefined ? { description: o.description } : {}),
    ...(o.retention !== undefined ? { retention: o.retention } : {}),
    ...(o.access !== undefined ? { access: o.access } : {}),
  }));
}

/**
 * Compare two output arrays for structural equality (prevents infinite loops).
 */
function outputsEqual(
  prev: readonly OutputDefinition[],
  next: readonly OutputDefinition[],
): boolean {
  if (prev.length !== next.length) return false;
  return prev.every((po, i) => {
    const co = next[i]!;
    return (
      po.name === co.name &&
      po.type === co.type &&
      po.path === co.path &&
      po.description === co.description &&
      po.retention === co.retention &&
      po.access === co.access
    );
  });
}

function collectReportOperations(
  step: Step,
  operations: OperationDefinition[],
): void {
  if (step.reports === undefined) return;
  for (const report of step.reports) {
    operations.push({ kind: "report", spec: report });
  }
}

function collectExportOperations(
  step: Step,
  stepId: string,
  operations: OperationDefinition[],
): void {
  for (const [name, decl] of step.outputs) {
    if (decl.type === "artifact") {
      operations.push(artifactExportOperation(name, decl, stepId));
    } else {
      operations.push({ kind: "exportOutput", name, type: decl.type });
    }
  }
}

function artifactExportOperation(
  name: string,
  decl: OutputDeclaration,
  stepId: string,
): OperationDefinition {
  if (decl.fromStdout === true) {
    return { kind: "exportStdout", name };
  }
  if (decl.path === undefined) {
    throw new SynthesisError(
      "INVALID_OUTPUT",
      `Artifact output '${name}' on step '${stepId}' must have a path`,
      stepId,
    );
  }
  return {
    kind: "exportArtifact",
    name,
    path: decl.path,
    ...(decl.retention !== undefined ? { retention: decl.retention } : {}),
    ...(decl.access !== undefined ? { access: decl.access } : {}),
  };
}

function collectImportOperations(
  step: Step,
  pipelineId: string,
  operations: OperationDefinition[],
  dependencies: Dependency[],
  seenDeps: Set<string>,
): void {
  for (const input of step.inputs) {
    if (input.kind !== "step") continue;
    const ref: StepRef = input;
    const producerId = resolveStepId(pipelineId, ref.step);
    const depKey =
      ref.type === "artifact"
        ? `artifact:${producerId}:${ref.output}`
        : `value:${producerId}:${ref.output}`;
    if (seenDeps.has(depKey)) continue;

    if (ref.type === "artifact") {
      operations.push({
        kind: "importArtifact",
        name: ref.output,
        from: producerId,
        output: ref.output,
      });
    }
    addDependency(dependencies, seenDeps, {
      kind: ref.type === "artifact" ? "artifact" : "value",
      producer: producerId,
      output: ref.output,
    });
  }
}

/**
 * Collect dependencies from StepRef bindings in call/component/downstream inputs.
 * These ensure the producer step runs before the call step so its output is available.
 */
function collectCallInputDeps(
  inputs:
    | Readonly<Record<string, Reference | InputLiteral>>
    | ReadonlyMap<string, Reference | InputLiteral>,
  pipelineId: string,
  dependencies: Dependency[],
  seenDeps: Set<string>,
): void {
  const entries =
    inputs instanceof Map ? inputs.entries() : Object.entries(inputs);
  for (const [, value] of entries) {
    if (
      typeof value === "object" &&
      value !== null &&
      !Array.isArray(value) &&
      "kind" in value
    ) {
      const ref = value as Reference;
      if (ref.kind === "step") {
        const producerId = resolveStepId(pipelineId, ref.step);
        addDependency(dependencies, seenDeps, {
          kind: ref.type === "artifact" ? "artifact" : "value",
          producer: producerId,
          output: ref.output,
        });
      }
    }
  }
}

function collectControlDeps(
  step: Step,
  pipelineId: string,
  dependencies: Dependency[],
  seenDeps: Set<string>,
): void {
  // Condition dependencies.
  if (step.condition?.kind === "step") {
    const ref = step.condition;
    const producerId = resolveStepId(pipelineId, ref.step);
    addDependency(dependencies, seenDeps, {
      kind: "value",
      producer: producerId,
      output: ref.output,
    });
  } else if (step.condition?.kind === "expression") {
    for (const ref of step.condition.refs) {
      if (ref.kind === "step") {
        const producerId = resolveStepId(pipelineId, ref.step);
        addDependency(dependencies, seenDeps, {
          kind: "value",
          producer: producerId,
          output: ref.output,
        });
      }
    }
  }

  // Control dependencies from dependsOn.
  for (const depName of step.dependsOn) {
    addDependency(dependencies, seenDeps, {
      kind: "control",
      producer: resolveStepId(pipelineId, depName),
    });
  }
}

function synthesizeEntry(entry: Entry, pipelineId: string): EntryDefinition {
  return {
    id: `${pipelineId}/${entry.node.id}`,
    trigger: entry.trigger,
    roots: entry.roots.map((r) => resolveStepId(pipelineId, r)),
  };
}

function addDependency(
  deps: Dependency[],
  seen: Set<string>,
  dep: Dependency,
): void {
  const key =
    dep.kind === "control"
      ? `control:${dep.producer}`
      : `${dep.kind}:${dep.producer}:${dep.output}`;
  if (seen.has(key)) return;

  // If a more specific (value/artifact) dep exists, skip control dep.
  // If adding a specific dep, remove any existing control dep for same producer.
  if (dep.kind === "control") {
    const hasSpecific = deps.some(
      (d) => d.producer === dep.producer && d.kind !== "control",
    );
    if (hasSpecific) return;
  } else {
    const controlIdx = deps.findIndex(
      (d) => d.producer === dep.producer && d.kind === "control",
    );
    if (controlIdx >= 0) {
      deps.splice(controlIdx, 1);
      seen.delete(`control:${dep.producer}`);
    }
  }

  seen.add(key);
  deps.push(dep);
}
