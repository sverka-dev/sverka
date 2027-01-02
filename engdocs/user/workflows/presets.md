# Presets — `@sverka/preset-node`

> **Work in progress.** Sverka is under active development. APIs may change
> without notice.

A preset is the standard pipeline for an ecosystem as one import instead of
hand-written steps. `@sverka/preset-node` ships the canonical node chain —
build → typecheck → lint → test — as a factory function. Composition is
authoring-time, not a merge protocol: see Spec 58 for the design and the
generic-merge dead end it replaced.

## Usage

```ts
import { Project, ShellStep } from "@sverka/workflow";
import { nodePipeline } from "@sverka/preset-node";

const proj = new Project("verify");
const ci = nodePipeline(proj, {
  pm: "bun", // default: npm
  checks: ["build", "typecheck", "lint", "test"], // subset = removal
  stepProps: {
    test: { dependsOn: ["lint", "build"] }, // prop-level tweak
    lint: { command: "bun run lint:strict" },
  },
});

// Repo-specific steps compose by ordinary addition — the factory returns
// the real Pipeline, you keep authoring into it with the same DSL.
new ShellStep(ci, "e2e", {
  command: "bun run test:e2e",
  dependsOn: ["build"],
});

export default proj;
```

## Contract

- **Step ids are the stable public API**: `build`, `typecheck`, `lint`,
  `test` under pipeline id `ci`. `dependsOn` references use the bare ids.
  Renaming one is a breaking change — pinned by test.
- **`checks` is removal.** A check absent from the list is never
  constructed; edges re-link through the subset (subset `["build", "test"]`
  leaves `test` depending on `build` directly). There is no other removal
  mechanism.
- **`stepProps` is tweaking.** Per-check partial props, applied at
  construction — before DSL normalization, so absence and emptiness stay
  distinct. Merged shallow per prop; `dependsOn` replaces the canonical
  edge wholesale when present.
- **Unknown ids fail loud.** `checks` entries and `stepProps` keys outside
  the canonical set throw at factory time — a typo never silently drops a
  check.
- **Addition means wiring roots.** A step you add runs only when an entry
  reaches it: edges are followed backward, so `dependsOn: ["build"]` does
  not make `e2e` run when the entry selects `test`. Either make an existing
  root depend on the added step, or add the step to the entry's `roots`.

- **Sharing is npm.** A team's shared config is a package exporting preset
  factories with its own defaults. Consumers version it through
  devDependencies; updates flow through dependabot/renovate. There is no
  registry or hub.
