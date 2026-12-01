# Sverka KEY-N specs

This directory is the native product-spec facade adopted from bro's
`brotocol/spec@2` format. New product specs use `SV-N` identifiers and the
`*.spec.md` filename marker.

The numbered `specs/<nn>-*/spec.md`, `specs/features/`, `specs/legacy/`, and
bead-keyed files remain the historical inventory. `SV-2` is the first migrated
exemplar (`specs/00-architecture/spec.md`); the remaining entries are
intentionally not rewritten in this adoption PR because links, ownership, and
wave references still depend on those paths. Migrate each entry when its
owning work is next changed, preserving the original text under a
`<!-- bro:migrated-content -->` marker as bro does.

Run `bun run spec:init` to create the first scaffold in a new checkout and
`bun run spec:lint` to validate all migrated KEY-N specs.
