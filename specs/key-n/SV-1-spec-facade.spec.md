---
template: brotocol/spec@2
id: SV-1
title: Sverka KEY-N spec facade
status: active
area: sdd
owns: ["specs/key-n/**"]
beads: ["sv-kxqx"]
aliases: []
---

# SV-1 — Sverka KEY-N spec facade

## Problem

Sverka's product inventory predates the bro KEY-N spec facade and is split
between numbered directory specs, feature notes, legacy plans, and bead-keyed
work items. That layout is useful historical context but has no uniform
identity, lifecycle, or machine-checkable entry point for new work.

## Design

New product specs use `brotocol/spec@2` frontmatter and `SV-N` identifiers.
The `specs/key-n/` root is the migrated view; legacy paths remain valid until
their owning work is migrated. `scripts/spec-init.ts` provides the local
scaffold and detects `.specify/` and `openspec/` without claiming either
tool's format. `scripts/spec-lint.ts` validates identity, lifecycle,
required sections, duplicate IDs, and KEY-N references.

## Verify

- `bun run spec:init` is idempotent and never overwrites a spec.
- `bun run spec:lint` rejects malformed metadata and dangling references.
- CI runs `bun run spec:lint` as a required repository gate.
