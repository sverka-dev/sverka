---
template: brotocol/spec@2
id: SV-2
title: Sverka architecture
status: draft
area: architecture
owns: ["specs/00-architecture/**"]
beads: []
aliases: ["00-architecture"]
---

# SV-2 — Sverka architecture

## Problem

The architecture inventory previously lived at `specs/00-architecture/spec.md`
with a numbered, path-based identity. It is now represented once in the KEY-N
view while the source path remains available to historical links.

## Design

SV-2 is the migration exemplar for the numbered inventory. Future edits should
move authoritative content here and preserve any unrevised source material
under the migration marker below.

<!-- bro:migrated-content -->

<!-- Migrated source: specs/00-architecture/spec.md; preserved verbatim. -->

## Verify

- The original numbered path remains in the inventory.
- The KEY-N identity and lifecycle pass `bun run spec:lint`.
