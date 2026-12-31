// Repo-config checks for `sverka doctor` (Spec 26): verify the merge
// doctrine the product assumes — protected default branch, required
// checks, conversation resolution, no force-push, auto-merge allowed.
// Access goes through the gh CLI so doctor needs no auth machinery of
// its own; anything missing degrades to an explicit skip, never silence.

import { spawnSync } from "node:child_process";

export interface RepoCheck {
  name: string;
  status: "ok" | "fail" | "skip";
  detail: string;
  section: "repo";
}

interface GhResult {
  ok: boolean;
  stdout: string;
}

function gh(args: readonly string[]): GhResult {
  try {
    const result = spawnSync("gh", ["api", ...args], {
      stdio: ["ignore", "pipe", "pipe"],
      encoding: "utf8",
      timeout: 15000,
    });
    return {
      ok: result.status === 0 && !result.error,
      stdout: (result.stdout ?? "").trim(),
    };
  } catch {
    return { ok: false, stdout: "" };
  }
}

function git(args: readonly string[], cwd: string): string | null {
  try {
    const result = spawnSync("git", args, {
      cwd,
      stdio: ["ignore", "pipe", "ignore"],
      encoding: "utf8",
      timeout: 5000,
    });
    if (result.status !== 0 || result.error) return null;
    return result.stdout.trim();
  } catch {
    return null;
  }
}

/** Parse owner/repo from a github.com remote URL (ssh or https form). */
export function parseGithubRemote(
  url: string,
): { owner: string; repo: string } | null {
  const match = url.match(/github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?$/);
  if (!match) return null;
  return { owner: match[1]!, repo: match[2]! };
}

function skipAll(reason: string): RepoCheck[] {
  return [
    {
      name: "repo-config",
      status: "skip",
      detail: reason,
      section: "repo",
    },
  ];
}

export function checkRepoConfig(cwd: string): RepoCheck[] {
  const remote = git(["remote", "get-url", "origin"], cwd);
  if (remote === null) {
    return skipAll("not a git repository or no origin remote");
  }
  const coords = parseGithubRemote(remote);
  if (coords === null) {
    return skipAll("origin is not a github.com remote");
  }
  const { owner, repo } = coords;

  // gh owns auth; an unauthenticated or missing gh fails every call the
  // same way, so probe once with the lightest endpoint.
  const repoInfo = gh([`repos/${owner}/${repo}`]);
  if (!repoInfo.ok) {
    return skipAll("gh CLI missing or not authenticated");
  }

  let defaultBranch = "main";
  let allowAutoMerge = false;
  try {
    const parsed = JSON.parse(repoInfo.stdout) as {
      default_branch?: string;
      allow_auto_merge?: boolean;
    };
    defaultBranch = parsed.default_branch ?? "main";
    allowAutoMerge = parsed.allow_auto_merge === true;
  } catch {
    return skipAll("could not parse repository metadata");
  }

  // Branch rules: the rules/branches endpoint merges every ruleset that
  // applies to the branch (but not classic protection, which is probed
  // separately). Either source satisfies a doctrine requirement.
  const branchRules = gh([
    `repos/${owner}/${repo}/rules/branches/${defaultBranch}`,
  ]);
  const ruleTypes = new Set<string>();
  if (branchRules.ok) {
    try {
      const rules = JSON.parse(branchRules.stdout) as { type?: string }[];
      for (const rule of rules) {
        if (typeof rule.type === "string") ruleTypes.add(rule.type);
      }
    } catch {
      // malformed rules payload — treat as no ruleset rules
    }
  }

  const protection = gh([
    `repos/${owner}/${repo}/branches/${defaultBranch}/protection`,
  ]);
  let classic = {
    requiredChecks: false,
    conversationResolution: false,
    forcePushBlocked: false,
    present: false,
  };
  if (protection.ok) {
    try {
      const parsed = JSON.parse(protection.stdout) as {
        required_status_checks?: { contexts?: string[] } | null;
        required_conversation_resolution?: { enabled?: boolean };
        allow_force_pushes?: { enabled?: boolean };
      };
      classic = {
        present: true,
        requiredChecks:
          (parsed.required_status_checks?.contexts?.length ?? 0) > 0,
        conversationResolution:
          parsed.required_conversation_resolution?.enabled === true,
        forcePushBlocked: parsed.allow_force_pushes?.enabled === false,
      };
    } catch {
      // malformed protection payload — treat as absent
    }
  }

  const protected_ = classic.present || ruleTypes.size > 0;
  const requiredChecks =
    classic.requiredChecks || ruleTypes.has("required_status_checks");
  const conversationResolution =
    classic.conversationResolution || ruleTypes.has("pull_request");
  const forcePushBlocked =
    classic.forcePushBlocked || ruleTypes.has("non_fast_forward");

  const check = (name: string, pass: boolean, detail: string): RepoCheck => ({
    name,
    status: pass ? "ok" : "fail",
    detail,
    section: "repo",
  });

  return [
    check(
      "default-branch-protection",
      protected_,
      protected_
        ? `${defaultBranch} is protected`
        : `${defaultBranch} has neither branch protection nor rulesets`,
    ),
    check(
      "required-status-checks",
      requiredChecks,
      requiredChecks
        ? "required check contexts configured"
        : "no required status checks on the default branch",
    ),
    check(
      "conversation-resolution",
      conversationResolution,
      conversationResolution
        ? "review threads must resolve before merge"
        : "unresolved threads do not block merging",
    ),
    check(
      "force-push-blocked",
      forcePushBlocked,
      forcePushBlocked
        ? "force pushes blocked"
        : "force pushes are allowed on the default branch",
    ),
    check(
      "auto-merge-allowed",
      allowAutoMerge,
      allowAutoMerge
        ? "auto-merge enabled"
        : "enable auto-merge in repository settings",
    ),
  ];
}
