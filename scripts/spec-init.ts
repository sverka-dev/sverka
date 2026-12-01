import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const repository = process.cwd();
const keyRoot = join(repository, "specs", "key-n");
const exemplar = join(keyRoot, "SV-1-spec-facade.spec.md");

if (existsSync(exemplar)) {
  console.log("spec init: KEY-N scaffold already exists at specs/key-n/");
  process.exit(0);
}

mkdirSync(keyRoot, { recursive: true });
writeFileSync(
  exemplar,
  `---
template: brotocol/spec@2
id: SV-1
title: Sverka KEY-N spec facade
status: draft
area: sdd
owns: []
beads: []
aliases: []
---

## Problem

## Design

## Verify
`,
);
console.log("spec init: created specs/key-n/SV-1-spec-facade.spec.md");
if (existsSync(join(repository, ".specify")))
  console.log(
    "spec init: detected .specify/; migration remains repository-owned",
  );
if (existsSync(join(repository, "openspec")))
  console.log(
    "spec init: detected openspec/; migration remains repository-owned",
  );
