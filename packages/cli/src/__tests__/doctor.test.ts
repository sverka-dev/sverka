import { describe, it, expect, vi, beforeEach } from "vitest";
import { parseGithubRemote } from "../internal/repo-checks.js";
import { main } from "../index.js";
import { CaptureWriter } from "./helpers/fixtures.js";

vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  return {
    ...actual,
    spawnSync: vi.fn(),
  };
});

import { spawnSync } from "node:child_process";

const mockedSpawnSync = vi.mocked(spawnSync);

function mockVersion(stdout: string, status = 0, stderr = "") {
  return {
    status,
    error: status === 0 ? undefined : new Error("not found"),
    stdout,
    stderr,
  } as unknown as ReturnType<typeof spawnSync>;
}

beforeEach(() => {
  mockedSpawnSync.mockReset();
  // Defaults are overwritten per test as needed.
  mockedSpawnSync
    .mockReturnValueOnce(mockVersion("v20.0.0"))
    .mockReturnValueOnce(mockVersion("1.3.14"))
    .mockReturnValueOnce(mockVersion("git version 2.43.0"));
});

describe("doctor command", () => {
  it("reports environment status (Node, Bun, git)", async () => {
    const out = new CaptureWriter();
    const code = await main(["doctor"], { output: out });
    expect(code).toBe(0);
    expect(out.stdoutText).toContain("node:");
    expect(out.stdoutText).toContain("bun:");
    expect(out.stdoutText).toContain("git:");
  });

  it("exit code 0 when all checks pass", async () => {
    const out = new CaptureWriter();
    const code = await main(["doctor"], { output: out });
    expect(code).toBe(0);
    expect(out.stdoutText).toContain("All checks passed");
  });

  it("--format json produces JSON output", async () => {
    const out = new CaptureWriter();
    const code = await main(["doctor", "--format", "json"], { output: out });
    expect(code).toBe(0);
    const parsed = JSON.parse(out.stdoutText.trim()) as {
      command: string;
      data: { checks: unknown[]; allOk: boolean };
    };
    expect(parsed.command).toBe("doctor");
    expect(Array.isArray(parsed.data.checks)).toBe(true);
    expect(
      (parsed.data.checks as { section?: string }[]).filter(
        (c) => c.section === "env" || c.section === undefined,
      ).length,
    ).toBeGreaterThanOrEqual(3);
    expect(parsed.data.allOk).toBe(true);
  });

  it("extracts a numeric version for each tool (not the raw --version line)", async () => {
    const out = new CaptureWriter();
    await main(["doctor", "--format", "json"], { output: out });
    const parsed = JSON.parse(out.stdoutText.trim()) as {
      data: { checks: { status: string; version: string }[] };
    };
    for (const check of parsed.data.checks) {
      if (check.status !== "ok") continue;
      // Version should be a numeric x.y.z, not e.g. "git version 2.43.0".
      expect(check.version).toMatch(/^\d+\.\d+\.\d+/);
    }
  });

  it("succeeds when Bun is missing because it is optional", async () => {
    mockedSpawnSync.mockReset();
    mockedSpawnSync
      .mockReturnValueOnce(mockVersion("v20.0.0"))
      .mockReturnValueOnce({
        status: -2,
        error: { code: "ENOENT" },
        stdout: "",
        stderr: "",
      } as unknown as ReturnType<typeof spawnSync>)
      .mockReturnValueOnce(mockVersion("git version 2.43.0"));

    const out = new CaptureWriter();
    const code = await main(["doctor", "--format", "json"], { output: out });
    expect(code).toBe(0);
    const parsed = JSON.parse(out.stdoutText.trim()) as {
      data: { checks: { name: string; status: string }[]; allOk: boolean };
    };
    const bun = parsed.data.checks.find((c) => c.name === "bun");
    expect(bun?.status).toBe("missing");
    expect(parsed.data.allOk).toBe(true);
  });
});

describe("doctor — repo-config checks", () => {
  function mockEnvThenRepo(repoResponses: readonly unknown[]) {
    mockedSpawnSync.mockReset();
    // env checks
    mockedSpawnSync
      .mockReturnValueOnce(mockVersion("v20.0.0"))
      .mockReturnValueOnce(mockVersion("1.3.14"))
      .mockReturnValueOnce(mockVersion("git version 2.43.0"));
    // real call order: names → remote get-url (expanded) → config
    // --get-all url (literal) → config --get-all pushurl.
    // Model the proxied sandbox faithfully: the expansion is rewritten
    // to the proxy host and does not parse, the literal keeps github.com
    mockedSpawnSync.mockReturnValueOnce(mockVersion("origin"));
    mockedSpawnSync.mockReturnValueOnce(
      mockVersion("https://proxy.example.com/github.com/sverka-dev/sverka.git"),
    );
    mockedSpawnSync.mockReturnValueOnce(
      mockVersion("git@github.com:sverka-dev/sverka.git"),
    );
    mockedSpawnSync.mockReturnValueOnce(mockVersion(""));
    // gh api calls in order: repo meta, rules/branches, protection
    for (const body of repoResponses) {
      mockedSpawnSync.mockReturnValueOnce(mockVersion(JSON.stringify(body)));
    }
  }

  const healthyRepo = [
    // meta
    { default_branch: "main", allow_auto_merge: true },
    // rules: required checks + pull_request rule WITH thread resolution
    // + non-fast-forward — the doctrine satisfied purely by rulesets
    [
      { type: "required_status_checks" },
      {
        type: "pull_request",
        parameters: { required_review_thread_resolution: true },
      },
      { type: "non_fast_forward" },
    ],
    // classic protection absent (404 shape is exercised in other tests);
    // an empty object must not count as protection
    {},
  ];

  it("reports repo checks as ok when doctrine is satisfied", async () => {
    mockEnvThenRepo(healthyRepo);
    const out = new CaptureWriter();
    const code = await main(["doctor", "--format", "json"], { output: out });
    const parsed = JSON.parse(out.stdoutText.trim()) as {
      data: {
        checks: { name: string; status: string; section?: string }[];
        allOk: boolean;
      };
    };
    const repo = parsed.data.checks.filter((c) => c.section === "repo");
    expect(repo.length).toBe(5);
    for (const check of repo) {
      expect(check.status).toBe("ok");
    }
    expect(parsed.data.allOk).toBe(true);
    expect(code).toBe(0);
  });

  it("does not count a bare pull_request ruleset as thread resolution", async () => {
    // regression: a pull_request ruleset rule only requires resolved
    // threads when its parameters say so — the type alone may carry
    // approval gates that leave threads non-blocking
    mockEnvThenRepo([
      { default_branch: "main", allow_auto_merge: true },
      [
        { type: "required_status_checks" },
        {
          type: "pull_request",
          parameters: { required_review_thread_resolution: false },
        },
        { type: "non_fast_forward" },
      ],
      {},
    ]);
    const out = new CaptureWriter();
    const code = await main(["doctor", "--format", "json"], { output: out });
    const parsed = JSON.parse(out.stdoutText.trim()) as {
      data: { checks: { name: string; status: string }[] };
    };
    const resolution = parsed.data.checks.find(
      (c) => c.name === "conversation-resolution",
    );
    expect(resolution?.status).toBe("fail");
    expect(code).toBe(3);
  });

  it("does not count an empty classic protection body as protection", async () => {
    // regression: a 200 with an effectively empty protection body is not
    // protection — without meaningful-signal detection the check passes
    // on classic.present alone
    mockEnvThenRepo([
      { default_branch: "main", allow_auto_merge: true },
      [],
      {},
    ]);
    const out = new CaptureWriter();
    const code = await main(["doctor", "--format", "json"], { output: out });
    const parsed = JSON.parse(out.stdoutText.trim()) as {
      data: { checks: { name: string; status: string }[] };
    };
    const protection = parsed.data.checks.find(
      (c) => c.name === "default-branch-protection",
    );
    expect(protection?.status).toBe("fail");
    expect(code).toBe(3);
  });

  it("fails doctor when the default branch is unprotected", async () => {
    mockedSpawnSync.mockReset();
    mockedSpawnSync
      .mockReturnValueOnce(mockVersion("v20.0.0"))
      .mockReturnValueOnce(mockVersion("1.3.14"))
      .mockReturnValueOnce(mockVersion("git version 2.43.0"))
      .mockReturnValueOnce(mockVersion("origin"))
      .mockReturnValueOnce(mockVersion("git@github.com:sverka-dev/sverka.git"))
      .mockReturnValueOnce(mockVersion("git@github.com:sverka-dev/sverka.git"))
      .mockReturnValueOnce(mockVersion(""))
      // repo meta ok
      .mockReturnValueOnce(
        mockVersion(
          JSON.stringify({ default_branch: "main", allow_auto_merge: false }),
        ),
      )
      // rules empty, protection 404
      .mockReturnValueOnce(mockVersion("[]"))
      .mockReturnValueOnce(mockVersion("", 1, "gh: Not Found (HTTP 404)"));

    const out = new CaptureWriter();
    const code = await main(["doctor", "--format", "json"], { output: out });
    const parsed = JSON.parse(out.stdoutText.trim()) as {
      data: {
        checks: { name: string; status: string; section?: string }[];
        allOk: boolean;
      };
    };
    const repo = parsed.data.checks.filter((c) => c.section === "repo");
    const protection = repo.find((c) => c.name === "default-branch-protection");
    expect(protection?.status).toBe("fail");
    expect(parsed.data.allOk).toBe(false);
    expect(code).toBe(3);
  });

  it("finds the github remote under a non-origin name", async () => {
    // regression: consumer repos often carry a non-github origin (mirror,
    // proxy) with the github remote as upstream — enumeration must reach it
    mockedSpawnSync.mockReset();
    mockedSpawnSync
      .mockReturnValueOnce(mockVersion("v20.0.0"))
      .mockReturnValueOnce(mockVersion("1.3.14"))
      .mockReturnValueOnce(mockVersion("git version 2.43.0"))
      // two remotes: origin is not github, upstream is
      .mockReturnValueOnce(mockVersion("origin\nupstream"))
      // origin candidates in call order: expanded, url literal, pushurl
      .mockReturnValueOnce(mockVersion("https://mirror.example.com/x.git"))
      .mockReturnValueOnce(mockVersion("https://mirror.example.com/x.git"))
      .mockReturnValueOnce(mockVersion(""))
      // upstream: expansion is the proxy (unparsable), literal is github
      .mockReturnValueOnce(
        mockVersion(
          "https://proxy.example.com/github.com/sverka-dev/sverka.git",
        ),
      )
      .mockReturnValueOnce(mockVersion("git@github.com:sverka-dev/sverka.git"))
      .mockReturnValueOnce(mockVersion(""))
      // repo meta ok
      .mockReturnValueOnce(
        mockVersion(
          JSON.stringify({ default_branch: "main", allow_auto_merge: true }),
        ),
      )
      .mockReturnValueOnce(mockVersion("[]"))
      .mockReturnValueOnce(mockVersion("", 1, "gh: Not Found (HTTP 404)"));

    const out = new CaptureWriter();
    await main(["doctor", "--format", "json"], { output: out });
    const parsed = JSON.parse(out.stdoutText.trim()) as {
      data: { checks: { name: string; status: string; section?: string }[] };
    };
    const repo = parsed.data.checks.filter((c) => c.section === "repo");
    // the section must not be skipped — the upstream github remote was found
    expect(repo.length).toBeGreaterThan(0);
    expect(repo[0]!.status).not.toBe("skip");
  });

  it("skips the repo section when not inside a git repository", async () => {
    // default mock: only the three env calls succeed; the git remote
    // call falls through to an unmocked undefined → treated as failure
    const out = new CaptureWriter();
    const code = await main(["doctor", "--format", "json"], { output: out });
    expect(code).toBe(0);
    const parsed = JSON.parse(out.stdoutText.trim()) as {
      data: { checks: { name: string; status: string; section?: string }[] };
    };
    const repo = parsed.data.checks.filter((c) => c.section === "repo");
    expect(repo.length).toBe(1);
    expect(repo[0]?.status).toBe("skip");
  });
});

describe("parseGithubRemote", () => {
  const cases: readonly (readonly [string, string | null])[] = [
    ["https://github.com/owner/repo.git", "owner/repo"],
    ["https://github.com:443/owner/repo.git", "owner/repo"],
    ["https://alice@github.com/owner/repo.git", "owner/repo"],
    ["ssh://git@github.com/owner/repo.git", "owner/repo"],
    ["ssh://git@github.com:22/owner/repo.git", "owner/repo"],
    ["git@github.com:owner/repo.git", "owner/repo"],
    ["alice@github.com:owner/repo", "owner/repo"],
    ["https://github.com/owner/repo/", "owner/repo"],
    ["https://gitlab.com/mirrors/github.com/owner/repo.git", null],
    ["https://evilgithub.com/owner/repo.git", null],
    ["not-a-url", null],
  ];
  for (const [url, want] of cases) {
    it(`parses ${url} -> ${want ?? "null"}`, () => {
      const got = parseGithubRemote(url);
      expect(got === null ? null : `${got.owner}/${got.repo}`).toBe(want);
    });
  }
});
