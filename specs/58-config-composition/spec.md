<!-- cspell:ignore composability -->

# Spec 58 — Config composition: presets, sharing, and merge semantics

## Problem

Every sverka consumer authors the same pipeline by hand. The bro pilot
cost 130 lines of config for 17 ordinary checks; the nx-devkit pilot
repeated the same shapes. The owner's vision — _configure once, run
everywhere the same_ — needs two things the authoring surface does not
have:

1. **Presets** — the standard node pipeline (install-aware build →
   typecheck → lint → test with correct edges) as one import instead of
   N hand-written steps.
2. **Composition** — a shared config distributed as an npm package, with
   per-repo overrides, so N repositories track one source of truth
   instead of copying 130 lines each.

Today neither exists: `sverka.config.ts` is a flat per-repo file, steps
register into pipelines as constructor side effects, and there is no
defined semantics for combining two configs.

## Non-goals

- **No DSL breakage.** The constructor-registration DSL stays. The
  master plan flagged a possible builder-API rewrite; this spec shows
  composition does not need it — merging operates on pipeline structure,
  not authoring syntax — and the window question becomes moot. (If a
  builder API is ever wanted for ergonomics, it is a separate spec.)
- No registry/hub for shared configs. A shared config is an npm package;
  versioning, caching, and distribution are already solved there.
- No cross-language composition. Configs are TypeScript; composition is
  TypeScript module composition.

## Key insight: composition happens on the graph, not the syntax

The constructor DSL is a registration mechanism — what it produces is a
`Project` of `Pipeline`s of steps with ids and props. Composition needs
no knowledge of how the steps were authored. It is a pure function over
structure:

```ts
compose(base: Project, override: Project): Project
```

A preset is then nothing more than a function that constructs and
returns a `Project` (or `Pipeline`) using the ordinary public DSL — the
same construct objects a hand-written config would produce. Consumers
import it, compose, and export the result as their config.

This is what makes the npm-package distribution work unchanged: the
shared package exports preset factories and partial projects; versioning
is semver; updates flow through the consumer's normal dependency update
path (and dependabot/renovate, which already watch package.json).

## Design

### 1. Merge semantics — by id, explicit wins

Composition is a left-to-right fold. `compose(base, override)`:

- **Steps merge by node id.** A step in `override` whose id matches a
  step in `base` _replaces the matched step's props_ — shallowly per
  prop key: `command` replaces `command`, `dependsOn` replaces
  `dependsOn` wholesale (never concatenates — concatenation makes
  removal impossible, and removal must be expressible). A prop absent
  from the override keeps the base value.
- **Unmatched steps are added.** Ordering: base order first, override
  additions appended in declaration order.
- **Removal is explicit.** `compose` accepts no deletion by absence —
  a config that does not mention a base step is not a statement about
  it. Removal is `remove(stepId)` in the override project's reserved
  metadata (see §3) or a dedicated `composeWithout` helper; absence
  semantics would make every partial config destructive.
- **Pipelines merge by id** under the same rule; new pipelines are
  added. **Entries merge by id**; their `roots` arrays replace wholesale
  for the same reason as `dependsOn`.
- **Id collision across different kinds is an error** — a step id that
  is a pipeline id in the other side fails loud, not silent shadowing.

Invalid input fails loud (repository rule): composing a non-project,
a duplicate-step config that is itself invalid, or a reference to a
removed step throws a `CompositionError` naming the id.

### 2. Presets are factories, not magic

```ts
// @sverka/preset-node (new package)
import { nodePipeline } from "@sverka/preset-node";

const proj = new Project("verify");
const ci = nodePipeline(proj, {
  pm: "bun", // or detect — same detector init uses
  checks: ["build", "typecheck", "lint", "test"], // subset selection
});
```

A preset factory:

- constructs steps through the public DSL — no privileged internals;
- exposes per-check overrides as ordinary options objects mapped to step
  props, so the common case needs no composition at all;
- is the _only_ supported way presets ship — no hidden registry of
  names, so third parties can publish presets identically.

The pilot-size proof: bro's pipeline as `nodePipeline(...)` plus a
handful of `compose` overrides must fit in ≤20 lines (phase-1 gate).

### 3. Project metadata for composition directives

`Project` gains an optional `composition` field (plain data, not a
construct): `{ remove?: string[] }`. It survives synthesis as far as
`compose` and no further — the Definition Graph never carries it.
Keeping it data-only means the serialized form stays declarative and a
future `.sverka.md` authoring surface can express it without code.

### 4. What `sverka doctor` gains

`doctor` already verifies the repo-config merge doctrine. Composition
adds one check to a later iteration (out of scope here, noted for the
roadmap): _shared-config drift_ — warn when the consumed preset package
version is behind the latest published, so N repos do not silently
pin N different ages of the standard pipeline.

## Consequences

- `compose` lands in `@sverka/workflow` as a pure exported function —
  it is graph structure, which is workflow's domain. Presets are
  separate packages (`@sverka/preset-node` first) so the core carries no
  ecosystem opinions.
- Nothing in the engine/runtime changes: composition resolves entirely
  at config-load time, before synthesis. The Definition Graph, IR, and
  compilers see only the merged result — no compile-time or run-time
  composition concepts leak downward.
- `init --detect` output stays flat and self-contained (no composition)
  — onboarding must produce a config the user can read top to bottom.
  Presets are an adoption step the user opts into afterwards; docs will
  show the migration path from a detected flat config to preset+overrides.

## Test plan (TDD, first implementation wave)

1. `compose` step-merge: same id replaces per-prop; absent props survive.
2. `compose` never concatenates `dependsOn`/`roots` — replacement proof.
3. Unmatched steps append in order; base order preserved.
4. Removal: `composition.remove` drops the step; referencing it in an
   edge afterwards throws `CompositionError` naming the id.
5. Kind collision (step id vs pipeline id) throws.
6. Round-trip: a composed project synthesizes and validates clean —
   the merge output is an ordinary project.
7. Preset smoke: `nodePipeline` produces the canonical edge order
   (build → typecheck → lint → test) with zero options.
