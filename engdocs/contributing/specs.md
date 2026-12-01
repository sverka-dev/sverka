# Product specs

Sverka uses bro's KEY-N product-spec facade for new and migrated product
specifications. A spec is a `*.spec.md` file under `specs/key-n/` with
`brotocol/spec@2` frontmatter:

```yaml
id: SV-1
title: A product capability
status: draft
area: runtime
owns: []
beads: []
aliases: []
```

The body must contain `## Problem`, `## Design`, and `## Verify`. IDs are
stable product identities, not branch names; references in prose and
`parent`/`superseded-by` metadata are checked by `bun run spec:lint`.

Run `bun run spec:init` to scaffold the first spec in a checkout. The command
reports `.specify/` or `openspec/` when present, but does not rewrite those
tool-owned inventories. Existing numbered, feature, legacy, and bead-keyed
specs are a migration inventory and remain supported until individually
migrated. Keep migrated source text under the `bro:migrated-content` marker,
following bro's conformance convention.
