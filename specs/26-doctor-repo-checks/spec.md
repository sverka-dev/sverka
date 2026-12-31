# Spec 26 — Doctor repo-config checks

**Status:** Active
**Package:** `sverka` (cli, `doctor` command)
**Related:** Spec 17 (cli)

## Overview

`sverka doctor` today checks the local environment (node, bun, git). The
merge doctrine the product is built around — protect the default branch,
require green checks and resolved threads, then let native auto-merge do
the rest — is a property of the _repository configuration_, not the code.
A repo that drifted (protection relaxed, required checks dropped,
conversation resolution off) silently breaks the doctrine every agent
relies on. Doctor gains a repo section that verifies the configuration
itself, so an agent running `sverka doctor` periodically surfaces drift
before it bites.

## Goals

- When the working directory is inside a git repository with a GitHub
  remote, `sverka doctor` additionally runs repo-config checks:
  - **default-branch protection** — the default branch is protected, by
    classic branch protection or a ruleset (either counts; classic
    protection API returning 404 does not mean unprotected).
  - **required status checks** — at least one required status check
    context is configured on the default branch (classic protection or
    ruleset).
  - **conversation resolution** — pull request review threads must be
    resolved before merging (classic `required_conversation_resolution`
    or a ruleset pull_request rule).
  - **force-push blocked** — force pushes are not allowed on the default
    branch (classic `allow_force_pushes` disabled or a ruleset
    non-fast-forward rule).
  - **auto-merge allowed** — the repository allows auto-merge
    (`allow_auto_merge` repo setting).
- Each check reports `ok` / `fail` / `skip` with a one-line detail.
- Degradation is explicit, never silent: not a git repo, no GitHub
  remote, or no usable auth (`gh` CLI missing or unauthenticated, no
  `GH_TOKEN`/`GITHUB_TOKEN` in env) makes the whole repo section `skip`
  with the reason — doctor's exit code is unaffected by skips.
- A failing repo check fails doctor the same way a missing required tool
  does (exit 3): repo-config drift is a required-check failure, not a
  warning.
- `--format json` carries the repo checks in the same `checks` array with
  a `section` field (`env` / `repo`) so agents can distinguish them.

## Non-goals

- Fixing the configuration (`doctor --fix`) — a later wave; the first
  version reports only.
- GitLab repo-config checks — the doctrine is provider-neutral but the
  first implementation targets GitHub; the check interface leaves room
  for a GitLab implementation.
- Verifying _which_ contexts are required — presence of at least one is
  the v1 bar; matching a project-specific required set belongs to a
  project config file, not doctor.

## Implementation notes

- Repo detection: `git remote get-url origin` (first github.com remote
  wins); owner/repo parsed from ssh and https forms.
- API access: `gh api` — the gh CLI owns authentication. When gh is
  missing or unauthenticated the repo section skips with that reason.
  Direct-REST fallback with env tokens is a possible later addition.
- Ruleset evaluation: `GET /repos/{o}/{r}/rulesets?includes_parents=false`
  plus branch rules `GET /repos/{o}/{r}/rules/branches/{branch}` and
  classic protection `GET /repos/{o}/{r}/branches/{branch}/protection`.
  The two sources are disjoint: the rules endpoint covers ruleset rules
  only, the protection endpoint covers classic settings — either
  satisfies a doctrine requirement. A ruleset `pull_request` rule counts
  as conversation resolution only when its parameters carry
  `required_review_thread_resolution: true`; the rule type alone may
  gate on approvals while leaving threads non-blocking. Endpoint
  failures other than a genuine 404 (rate limits, 403, timeouts) skip
  the section rather than manufacture false doctrine failures.
