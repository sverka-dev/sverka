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
  /** Why the call failed, for honest skip/ detail messages. */
  failure?: "not-installed" | "not-authenticated" | "request-failed";
  stderr?: string;
}

function gh(args: readonly string[]): GhResult {
  try {
    const result = spawnSync("gh", ["api", ...args], {
      stdio: ["ignore", "pipe", "pipe"],
      encoding: "utf8",
      timeout: 15000,
    });
    const stdout = (result.stdout ?? "").trim();
    const stderr = (result.stderr ?? "").trim();
    if (result.status === 0 && !result.error) {
      return { ok: true, stdout };
    }
    const errno = (result.error as NodeJS.ErrnoException | undefined)?.code;
    let failure: GhResult["failure"] = "request-failed";
    if (errno === "ENOENT") {
      failure = "not-installed";
    } else if (
      /not logged into|authentication required|gh auth login/i.test(stderr)
    ) {
      failure = "not-authenticated";
    }
    return { ok: false, stdout, failure, stderr };
  } catch {
    return { ok: false, stdout: "", failure: "request-failed" };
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

/** Parse owner/repo from a github.com remote URL. URL-form remotes
 * (https, ssh, git — with optional userinfo, port, trailing slash) parse
 * with `URL` and compare the hostname; SCP-style remotes
 * (`git@github.com:owner/repo`) get a dedicated pattern. A github.com
 * string inside another host's path (a mirror) is not a GitHub remote. */
export function parseGithubRemote(
  url: string,
): { owner: string; repo: string } | null {
  const scp = url.match(/^[^@/]+@github\.com:([^/]+)\/([^/]+?)(?:\.git)?\/?$/i);
  if (scp) return { owner: scp[1]!, repo: scp[2]! };
  try {
    const parsed = new URL(url);
    if (parsed.hostname !== "github.com") return null;
    if (!["https:", "http:", "ssh:", "git:"].includes(parsed.protocol)) {
      return null;
    }
    const parts = parsed.pathname
      .replace(/^\//, "")
      .replace(/\/$/, "")
      .replace(/\.git$/, "")
      .split("/");
    if (parts.length !== 2 || parts[0] === "" || parts[1] === "") {
      return null;
    }
    return { owner: parts[0]!, repo: parts[1]! };
  } catch {
    return null;
  }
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
  // `git remote -v` applies url.insteadOf rewriting — in proxied sandboxes
  // every github.com URL displays as the proxy host and the parse fails.
  // `git config --get remote.<name>.url` returns the literal configured
  // value, so enumerate names first, then read each URL verbatim.
  const names = git(["remote"], cwd);
  if (names === null) {
    return skipAll("not a git repository or no remotes");
  }
  // any remote may be the GitHub one — origin is the common case but
  // forks often carry upstream mirrors under other names
  let coords: { owner: string; repo: string } | null = null;
  for (const name of names.split("\n")) {
    const remote = name.trim();
    if (remote === "") continue;
    // Collect every candidate URL form: all multi-valued url entries,
    // pushurl, and the insteadOf-expanded form. The literal covers
    // proxied sandboxes (rewrite masks github.com in display commands);
    // the expansion covers user aliases (gh:owner/repo → github.com).
    // Order matters: the expanded fetch URL is what git actually talks
    // to — it wins over literals and push URLs, so a fork pushurl never
    // outranks the project's real fetch identity. Literals still matter:
    // in proxied sandboxes the expansion rewrites github.com away.
    const candidates: string[] = [];
    const expanded = git(["remote", "get-url", remote], cwd);
    if (expanded !== null && expanded.trim() !== "") {
      candidates.push(expanded.trim());
    }
    for (const key of ["url", "pushurl"]) {
      const values = git(
        ["config", "--get-all", `remote.${remote}.${key}`],
        cwd,
      );
      if (values !== null) {
        candidates.push(
          ...values
            .split("\n")
            .map((v) => v.trim())
            .filter((v) => v !== ""),
        );
      }
    }
    for (const candidate of candidates) {
      coords = parseGithubRemote(candidate);
      if (coords !== null) break;
    }
    if (coords !== null) break;
  }
  if (coords === null) {
    return skipAll("no github.com remote configured");
  }
  const { owner, repo } = coords;

  // gh owns auth; an unauthenticated or missing gh fails every call the
  // same way, so probe once with the lightest endpoint.
  const repoInfo = gh([`repos/${owner}/${repo}`]);
  if (!repoInfo.ok) {
    if (repoInfo.failure === "not-installed") {
      return skipAll("gh CLI is not installed");
    }
    if (repoInfo.failure === "not-authenticated") {
      return skipAll("gh CLI is not authenticated (gh auth login)");
    }
    const detail = repoInfo.stderr?.split("\n")[0]?.slice(0, 120);
    return skipAll(
      `repository metadata request failed${detail ? `: ${detail}` : ""}`,
    );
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
    `repos/${owner}/${repo}/rules/branches/${encodeURIComponent(defaultBranch)}?per_page=100`,
  ]);
  const ruleTypes = new Set<string>();
  if (branchRules.ok) {
    try {
      const rules = JSON.parse(branchRules.stdout) as {
        type?: string;
        parameters?: { required_review_thread_resolution?: boolean };
      }[];
      for (const rule of rules) {
        if (typeof rule.type === "string") ruleTypes.add(rule.type);
        // a pull_request ruleset rule only requires thread resolution
        // when its parameters say so — the rule type alone carries gates
        // like required approvals that leave threads non-blocking
        if (
          rule.type === "pull_request" &&
          rule.parameters?.required_review_thread_resolution === true
        ) {
          ruleTypes.add("required_conversation_resolution");
        }
      }
    } catch {
      // malformed rules payload — treat as no ruleset rules
    }
  }

  const protection = gh([
    `repos/${owner}/${repo}/branches/${encodeURIComponent(defaultBranch)}/protection`,
  ]);
  // a non-404 failure (rate limit, 403, timeout) is not proof of missing
  // protection — treating it as absent manufactures false doctrine
  // failures, so skip the section honestly instead
  if (!protection.ok && !/HTTP 404/.test(protection.stderr ?? "")) {
    return skipAll(
      "could not read branch protection state (API error other than 404)",
    );
  }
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
        required_pull_request_reviews?: unknown;
        required_conversation_resolution?: { enabled?: boolean };
        enforce_admins?: { enabled?: boolean };
        restrictions?: unknown;
        allow_force_pushes?: { enabled?: boolean };
      };
      // a 200 with an effectively empty body is not protection: require
      // at least one enforcing signal before counting it
      const extended = parsed as {
        lock_branch?: { enabled?: boolean };
        required_linear_history?: { enabled?: boolean };
        required_signatures?: { enabled?: boolean };
      };
      const meaningful =
        parsed.required_status_checks != null ||
        parsed.required_pull_request_reviews != null ||
        parsed.required_conversation_resolution?.enabled === true ||
        parsed.enforce_admins?.enabled === true ||
        parsed.restrictions != null ||
        extended.required_linear_history?.enabled === true ||
        extended.required_signatures?.enabled === true ||
        extended.lock_branch?.enabled === true;
      classic = {
        present: meaningful,
        requiredChecks:
          (parsed.required_status_checks?.contexts?.length ?? 0) > 0,
        conversationResolution:
          parsed.required_conversation_resolution?.enabled === true,
        // inside a present protection the force-push permission only
        // exists when explicitly enabled — absence means blocked
        forcePushBlocked:
          meaningful && parsed.allow_force_pushes?.enabled !== true,
      };
    } catch {
      // malformed protection payload — treat as absent
    }
  }

  const protected_ = classic.present || ruleTypes.size > 0;
  const requiredChecks =
    classic.requiredChecks || ruleTypes.has("required_status_checks");
  const conversationResolution =
    classic.conversationResolution ||
    ruleTypes.has("required_conversation_resolution");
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
