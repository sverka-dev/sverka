<!-- cspell:ignore composability -->

# Spec 58 — Config composition: presets and sharing

## Problem

Every sverka consumer authors the same pipeline by hand. The bro pilot
cost 130 lines of config for 17 ordinary checks; the nx-devkit pilot
repeated the same shapes. The owner's vision — _configure once, run
everywhere the same_ — needs two things the authoring surface does not
have:

1. **Presets** — the standard node pipeline (install-aware build →
   typecheck → lint → test with correct edges) as one import instead of
   N hand-written steps.
2. **Sharing** — the preset distributed as an npm package, so N
   repositories track one source of truth with correct versioning.

## The generic-merge dead end (first draft, abandoned)

The first draft of this spec proposed a generic `compose(base, override)`
over constructed `Project` trees. Review found it unworkable without
re-architecting the DSL, for reasons worth recording:

- **Omission is not representable after construction.** The `Step`
  constructor normalizes an omitted `dependsOn` to `[]` — afterwards,
  "the override says nothing about this prop" and "the override says
  empty" are indistinguishable, and per-prop merge semantics collapse.
  Fixing it means threading "absent" through every constructor —
  a DSL-wide semantics change with broad blast radius.
- **Cloning construct trees is heavy machinery.** Constructs register
  into their scope at construction; a merged output project requires
  re-instantiating every step type from its props — a per-class cloning
  protocol across the whole step taxonomy.
- **Id scoping is ambiguous.** Bare step ids collide across pipelines;
  merge keys would need path qualification everywhere.

All three costs buy a capability — arbitrary two-tree merge — that the
actual adoption cases do not need. The cases are: _use the standard
pipeline, tweak a few props, add a few repo-specific steps, occasionally
drop a check._ All four are expressible without generic merge.

## Design: composition at authoring time, not on constructs

### 1. Presets are factories with options

```ts
// @sverka/preset-node (new package)
import { Project, ShellStep } from "@sverka/workflow";
import { nodePipeline } from "@sverka/preset-node";

const proj = new Project("verify");
const ci = nodePipeline(proj, {
  pm: "bun", // default: npm — commands are static strings; consumers wanting detection resolve it at config-load time and pass the result
  checks: ["build", "typecheck", "lint", "test"], // subset = removal
  stepProps: {
    test: { dependsOn: ["lint", "build"] }, // prop-level tweak
    lint: { command: "bun run lint:strict" },
  },
});

// repo-specific steps compose by ordinary addition — references are
// plain objects, no merge machinery needed
new ShellStep(ci, "e2e", {
  command: "bun run test:e2e",
  dependsOn: ["build"],
});

export default proj;
```

The contract:

- `nodePipeline` constructs steps through the **public DSL** and returns
  the `Pipeline` — the consumer keeps authoring into it with the same
  DSL. Nothing hidden, nothing privileged; third-party presets ship
  identically.
- **`checks` is the removal mechanism.** A check absent from the list is
  never constructed — removal by construction, not by post-hoc deletion.
  No removal API exists anywhere else.

- **Edge repair rule.** Edges re-link through the subset: each retained
  check depends on its nearest _retained_ predecessor in canonical order
  (build → typecheck → lint → test). Retaining only `["build", "test"]`
  leaves `test` depending on `build` directly; a retained check with no
  retained predecessor has no dependency edge.
- **`stepProps` is the tweak mechanism.** Per-check partial props,
  applied _at construction_ — before normalization, so absence and
  emptiness stay distinct exactly where the distinction lives. Merging
  is the factory's internal business (`{ ...defaults, ...stepProps[id] }`
  per prop key, `dependsOn` replacing wholesale) and never a cross-tree
  problem.
- **Unknown ids fail loud.** `checks` entries and `stepProps` keys outside
  the canonical set throw at factory time — a typo must never silently
  drop a check.
- **Addition means wiring roots.** A consumer-added step runs only when an
  entry reaches it: either it is reachable backward from an existing root,
  or the consumer adds it to the entry's `roots` explicitly. Depends-on
  edges are followed backward, not forward — `dependsOn: ["build"]` does
  not make `e2e` run when the entry selects `test`. The factory takes no
  position on entries; wiring is the consumer's authoring act, and the
  preset documentation must say so.
- **Addition is the composition mechanism for everything else.** Because
  the factory returns the real pipeline object, repo-specific steps are
  ordinary steps. `dependsOn` references use the step ids the preset
  documents (stable contract: bare ids, `"build"`, `"test"`, …).

### 2. Sharing is npm, nothing else

The shared config of an organization is an npm package exporting preset
factories (and possibly small helper constants). Consumers depend on it
in devDependencies; version updates flow through the standard dependency
update path — dependabot/renovate included. There is no registry, hub,
or resolution protocol to design, secure, or operate. A preset package's
own semver is the compatibility contract: step ids and pipeline shape
are its public API.

### 3. `sverka init` stays flat

`init --detect` output remains a flat, self-contained config — onboarding
must produce something readable top to bottom with zero indirection.
Presets are the explicit second step; the docs show the migration from
a detected flat config to preset-plus-additions.

### 4. What this spec deliberately leaves open

If arbitrary config-to-config merge ever becomes a real need (not a
hypothetical one), the honest path is the DSL refinement the first draft
avoided: constructors preserve `undefined` for omitted collection props
and normalization moves to synthesis. That is a breaking-adjacent change
with its own spec, justified only by demonstrated demand — not by
symmetry.

## Consequences

- `@sverka/preset-node` is a new package in the monorepo, depending only
  on `@sverka/workflow`. No engine, IR, compiler, or runtime changes —
  composition is done before synthesis ever runs.
- The pilot-size gate (phase 1): bro's pipeline as `nodePipeline` plus
  additions fits in ≤20 lines; two repos share one npm config package
  with per-repo additions.
- `doctor` gains nothing yet; the shared-config-drift check (preset
  version freshness) is noted for the apply-era roadmap.

## Test plan (TDD, first implementation wave)

1. `nodePipeline` with zero options produces the canonical chain —
   build → typecheck → lint → test, each `dependsOn` its predecessor —
   and the pipeline validates clean after synthesis.
2. `checks` subset: `["build", "test"]` constructs exactly two steps;
   `test` re-links directly to `build` (edge rewriting through the
   subset, no dangling references).
3. `stepProps` tweak: a replacement `command` lands on the constructed
   step; untouched props keep preset defaults.
4. Addition interop: a consumer step declared after the factory call
   can reference preset step ids in `dependsOn` and validates clean.
5. `pm` selection changes emitted commands (`npm run` vs `bun run`).
6. Kind stability: the preset's documented ids are pinned by test —
   renaming one is a detected breaking change.
