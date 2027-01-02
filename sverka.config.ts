import {
  Project,
  Pipeline,
  ShellStep,
  Entry,
  push,
  changeRequest,
  manual,
  schedule,
} from "@sverka/workflow";

const proj = new Project("sverka");

// Least privilege for generated CI — contents:read only. This workflow
// also runs on pull_request from forks with a read-only token; nothing in
// the pipeline calls the Actions API, so actions:read would only widen
// what PR-controlled code can reach (other runs' artifacts).
const ci = new Pipeline(proj, "ci", {
  permissions: { contents: "read" },
});

// Build first: package tests resolve workspace deps via dist/.
const build = new ShellStep(ci, "build", {
  command: "bun run build",
});
const typecheck = new ShellStep(ci, "typecheck", {
  command: "bun run typecheck",
  dependsOn: [build.node.id],
});
const lint = new ShellStep(ci, "lint", {
  command: "bun run lint",
  dependsOn: [typecheck.node.id],
});
const specLint = new ShellStep(ci, "spec-lint", {
  command: "bun run spec:lint",
  dependsOn: [typecheck.node.id],
});
const test = new ShellStep(ci, "test", {
  command: "bun run test",
  dependsOn: [lint.node.id],
});

// Emits SARIF on stdout → collected as a finding artifact for the policy
// gate. Per-package `lint:sarif` nx targets cache each eslint run; a
// package only passes its target when eslint wrote a non-empty report
// (findings still exit 0 — the report exists), so a fatal eslint crash
// fails the step instead of silently dropping the package from the merge.
// Policy is the gate on findings, not eslint's exit code.
const lintSarif = new ShellStep(ci, "lint-sarif", {
  command: "bun run lint:sarif",
  runtime: { shell: "sh" },
  outputs: { "eslint.sarif": { type: "artifact", fromStdout: true } },
});

// Policy gate on the lint SARIF (Spec 16). DEFAULT_POLICY fails on any
// high-severity finding and on new medium-severity findings (no baseline).
// The artifact lands as a bare file locally and under <name>/<name> in CI
// (download-artifact treats `path` as a directory) — `find` resolves both.
const policy = new ShellStep(ci, "policy", {
  command:
    "bun packages/cli/src/bin.ts policy --findings \"$(find eslint.sarif -type f -name '*.sarif' | head -n1)\"",
  runtime: { shell: "sh" },
  inputs: [
    {
      kind: "step",
      step: lintSarif.node.id,
      output: "eslint.sarif",
      type: "artifact",
    },
  ],
});

// Dependency vulnerabilities (bun audit exits non-zero on findings).
// GHSA-238p-pmpm-9mq7 (katex, low) is pinned to ^0.16 by markdownlint —
// the 0.18 fix is a transitive major bump upstream doesn't allow yet.
// audit-recheck below fails once an ignored advisory stops appearing —
// i.e. the fix shipped and the lockfile picked it up — so stale ignores
// get removed instead of silently masking new findings forever.
const AUDIT_IGNORES = ["GHSA-238p-pmpm-9mq7"];
const auditIgnoreFlags = AUDIT_IGNORES.map((id) => `--ignore ${id}`).join(" ");
const auditIgnoreIds = AUDIT_IGNORES.join(" ");
const audit = new ShellStep(ci, "audit", {
  command: "bun audit " + auditIgnoreFlags,
});
const auditRecheck = new ShellStep(ci, "audit-recheck", {
  // `sh -e` aborts on a bare failing `out=$(...)` assignment, so
  // `|| rc=$?` captures the exit code without tripping the shell.
  command:
    "rc=0; out=$(bun audit 2>&1) || rc=$?; " +
    'if [ "$rc" -ne 0 ] && ! echo "$out" | grep -q "GHSA-"; then echo "bun audit failed (registry/infra) — recheck skipped"; exit 0; fi; ' +
    'missing=""; for id in ' +
    auditIgnoreIds +
    '; do echo "$out" | grep -q "$id" || missing="$missing $id"; done; ' +
    '[ -z "$missing" ] || { echo "upstream fix shipped — remove audit ignores:$missing"; exit 1; }; echo "all ignored advisories still apply"',
  runtime: { shell: "sh" },
});

// Formatting gate — prettier version is pinned in devDependencies/lockfile.
const format = new ShellStep(ci, "format", {
  command: "bunx nx run repo-checks:format",
});

// Self-check: runs the CLI from source — tsconfig paths resolve @sverka/*
// deps to src/, so no in-job build is needed even on a fresh runner.
const doctor = new ShellStep(ci, "doctor", {
  command: "bun packages/cli/src/bin.ts doctor",
});

// Onboarding gate — the phase 0 exit criterion: `init --detect &&
// sverka run` must pass with zero manual edits on the three consumer
// shapes (node-plain, nx-monorepo, bun). The npm fixture exercises the
// real registry install; the others prove detection fidelity (nx edges,
// pm detection) against the linked local workflow build.
const onboardingE2e = new ShellStep(ci, "onboarding-e2e", {
  // CI jobs are isolated runners: `needs: build` orders but does not ship
  // dist/. The fixture installs resolve the workflow package through its
  // dist exports (file:/link: copy the checkout), so the build must happen
  // in-job — the nx cache keeps the repeat near-instant locally.
  command: "bun run build && bun scripts/onboarding-e2e.ts",
  // shell operators need the shell runtime — the host driver rejects
  // `&&` in a bare command before anything starts
  runtime: { shell: "sh" },
  dependsOn: [build.node.id],
});

// Drift guard: .github/workflows/sverka.yml must equal `compile --pin`
// output — catches edits to the generated file (e.g. dependabot bumps
// that belong in the compiler's pinned-actions registry instead).
// compile exits non-zero on error diagnostics (e.g. unpinned actions),
// so its exit code is propagated explicitly — a bare `| diff` would
// mask a failed compile when the emitted YAML happens to match.
const drift = new ShellStep(ci, "workflow-drift", {
  command:
    'd=$(mktemp -d) && trap \'rm -rf "$d"\' EXIT && bun packages/cli/src/bin.ts compile --target github --pin --output-dir "$d" && diff "$d/.github/workflows/ci.yml" .github/workflows/sverka.yml && diff "$d/.github/workflows/repo-health.yml" .github/workflows/repo-health.yml',
  runtime: { shell: "sh" },
});

// Docs gate — markdownlint over engdocs/specs/website/root docs.
// markdownlint-cli2 and .markdownlint.json were already in the repo;
// this step is what makes them a gate instead of decoration.
const docs = new ShellStep(ci, "docs", {
  command: "bunx nx run repo-checks:docs",
});

// CLI dogfood — every read-only command must work on this repo.
const cliSmoke = new ShellStep(ci, "cli-smoke", {
  command:
    "bun packages/cli/src/bin.ts validate && bun packages/cli/src/bin.ts plan --format json && bun packages/cli/src/bin.ts discover --format json && bun packages/cli/src/bin.ts graph && bun packages/cli/src/bin.ts check --format json",
  runtime: { shell: "sh" },
});

// Dependency boundary — UI frameworks (ink/react/web servers) must stay
// out of the core packages; reporter is the only place they may live.
const depBoundary = new ShellStep(ci, "dep-boundary", {
  command:
    "! grep -rE 'from \"(ink|react|react-dom|express|fastify|ws)\"' packages/cli/src packages/sdk/src packages/runtime/src packages/workflow/src packages/verification/src packages/compiler/src packages/storage/src && ! grep -E '\"(ink|react|react-dom|express|fastify)\":' packages/cli/package.json packages/sdk/package.json packages/runtime/package.json packages/workflow/package.json packages/verification/package.json packages/compiler/package.json packages/storage/package.json",
  runtime: { shell: "sh" },
});

// Spelling gate — cspell with the project dictionary in cspell.json
// (Sverka/SARIF domain vocabulary is whitelisted there, not disabled).
const spell = new ShellStep(ci, "spell", {
  command: "bunx nx run repo-checks:spell",
});

// Secret scanning — secretlint recommend preset; .secretlintignore scopes
// out vendor, lockfiles and generated output.
const secrets = new ShellStep(ci, "secrets", {
  command: "bunx nx run repo-checks:secrets",
});

// Dead code / dependency hygiene — knip.json scopes out vendor, generated
// output, fixtures and the intentional compat surface. Configuration
// hints are advisory; findings fail the gate.
const deps = new ShellStep(ci, "deps", {
  command: "bunx nx run repo-checks:deps",
});

// Package metadata gate — publint per package via the `packlint` nx target
// (per-package cache; the target's dependsOn build produces dist/ in-job).
// Suggestions (e.g. missing sideEffects) don't fail; errors do.
// Ordered after test: each target's internal nx dependsOn-build rewrites
// dist/, while test-spawned dist readers (bin.test.ts, public-api.test.ts)
// and the other lint step's reads can't tolerate a concurrent clean.
const packlint = new ShellStep(ci, "packlint", {
  command: "bun run lint:pack",
  dependsOn: [test.node.id],
});

// Types-in-package gate — attw validates that published types actually
// resolve under the esm-only profile (all packages are "type": "module";
// the CJS matrix is deliberately out of scope). Per-package nx cache.
const typelint = new ShellStep(ci, "typelint", {
  command: "bun run lint:attw",
  dependsOn: [packlint.node.id],
});

// Workflow lint — actionlint checks the hand-written workflows AND the
// generated sverka.yml via the cached `repo-checks:actionlint` nx target.
// Installed from source at a pinned tag; Go is preinstalled on GitHub
// runners and in the devenv image.
const actionlint = new ShellStep(ci, "actionlint", {
  command: "bunx nx run repo-checks:actionlint",
});

// zizmor version pinned once, so the ci gate and the doctor run the
// same audits — a PATH-installed zizmor is used locally when present,
// the pinned one everywhere else.
const ZIZMOR_VERSION = "1.30.1";

/** The zizmor invocation, shared by the ci gate and the doctor step. */
function zizmorCommand(): string {
  return (
    "if command -v zizmor >/dev/null 2>&1; then zizmor --version; " +
    `zizmor .github/workflows/; else pipx run --spec zizmor==${ZIZMOR_VERSION} zizmor .github/workflows/; fi`
  );
}

// Workflow security audit — zizmor lints every workflow file (generated
// and hand-written) for template injection, unpinned actions, credential
// leaks. A PATH-installed zizmor (brew/uv) wins locally; otherwise pipx
// runs the pinned spec — pipx is preinstalled on GH runners, so CI always
// takes the pinned branch. The PATH branch echoes the resolved version so
// the audit log shows which scanner produced the verdict. if-form, not
// && ||: a nonzero zizmor verdict must not trigger the pipx fallback.
// shell: sh is required locally — the host driver spawns command[0]
// directly when no shell is set, so a bare `if` would never reach a shell.
const zizmor = new ShellStep(ci, "zizmor", {
  command: zizmorCommand(),
  runtime: { shell: "sh" },
});

// Recursive dogfood — sverka runs itself inside CI. The inner run targets
// the manual self-demo entry below (never this step — no recursion) and
// exercises the whole local engine in one job: scheduling → step exec →
// artifact export → findings collection → policy verdict → HTML report.
// The report is uploaded as a CI artifact (outputs → upload-artifact).
const selfRun = new ShellStep(ci, "self-run", {
  command:
    "bun packages/cli/src/bin.ts run --entry ci/self-demo --format html --output .sverka/report.html",
  runtime: { shell: "sh" },
  outputs: {
    "sverka-report": { type: "artifact", path: ".sverka/report.html" },
  },
});

// Shared roots for the push and pull_request entries — both triggers run
// the full check set so forks and merge refs get identical coverage.
const ciRoots = [
  test.node.id, // pulls build → typecheck → lint via dependsOn
  specLint.node.id,
  policy.node.id, // pulls lint-sarif via artifact input
  audit.node.id,
  auditRecheck.node.id,
  format.node.id,
  doctor.node.id,
  drift.node.id,
  docs.node.id,
  cliSmoke.node.id,
  depBoundary.node.id,
  spell.node.id,
  secrets.node.id,
  deps.node.id,
  packlint.node.id,
  typelint.node.id,
  actionlint.node.id,
  zizmor.node.id,
  selfRun.node.id,
  onboardingE2e.node.id,
];

export const onPush = new Entry(ci, "on-push", {
  trigger: push(),
  roots: ciRoots,
});

// PR trigger — every job permission is read-scoped, so fork PRs run the
// same checks under the read-only token.
export const onPr = new Entry(ci, "on-pr", {
  trigger: changeRequest(),
  roots: ciRoots,
});

// Manual entry — adds workflow_dispatch to the compiled workflow and is the
// inner target of the self-run step. Roots are cheap steps only: lint-sarif
// feeds the findings/policy path, dep-boundary exercises multi-step runs.
export const selfDemo = new Entry(ci, "self-demo", {
  trigger: manual(),
  roots: [lintSarif.node.id, depBoundary.node.id],
});

// ---------------------------------------------------------------------------
// GitHub-side repo health — remote-state checks via the gh CLI. Unlike the
// ci pipeline (which verifies code), these verify project hygiene on GitHub
// itself: main CI green, no review debt, no merged-branch litter, no open
// dependabot alerts. The secret GITHUB_TOKEN input lands as a workflow-level
// env var in compiled output (gh reads GITHUB_TOKEN natively); locally it
// stays empty and gh falls back to stored auth.
// ---------------------------------------------------------------------------
const repoHealth = new Pipeline(proj, "repo-health", {
  permissions: {
    contents: "read",
    "pull-requests": "read",
    checks: "read",
    "security-events": "read",
    // main-green reads actions/runs/{id} to resolve its own check suite.
    actions: "read",
  },
  inputs: {
    GITHUB_TOKEN: { type: "string", secret: true, default: "" },
  },
  // Jobs only call `gh api`/`gh pr list`/`git ls-remote` — no toolchain
  // needed, but gh/git resolve the repo from the checkout, so keep it.
  bootstrap: "checkout",
});

// Every GitHub Actions check-run on main's HEAD must be green — aggregated
// across all workflows, so a red box on any workflow reports main as not
// green. The current run's own check suite is excluded: while repo-health
// executes, its own jobs are in_progress check-runs on the same commit and
// would fail the gate deterministically. External app checks (SonarCloud
// etc.) are a different signal.
//
// Only the LATEST run per check name counts. The API returns every run ever
// executed for the commit, so a superseded failure (a workflow that failed
// before its config was fixed, then re-ran green) would keep main red
// forever — branch protection evaluates the latest check per name too.
//
// The own-suite exclusion needs the run id, which only exists inside
// Actions. An on-demand local run (`sverka run --entry repo-health/check`)
// has no current suite to exclude, so it checks every latest check.
const mainGreen = new ShellStep(repoHealth, "main-green", {
  command:
    'suite=""; if [ -n "$GITHUB_RUN_ID" ]; then suite=$(gh api \'repos/{owner}/{repo}/actions/runs/\'"$GITHUB_RUN_ID" --jq .check_suite_id) || exit 1; fi; out=$(gh api --paginate --slurp \'repos/{owner}/{repo}/commits/main/check-runs?per_page=100\' | jq -r --arg suite "$suite" \'map(.check_runs) | add | group_by(.name) | map(last)[] | select(.app.slug=="github-actions") | select((.check_suite.id | tostring) != $suite) | select(.conclusion != "success" and .conclusion != "skipped" and .conclusion != "neutral") | "\\(.name) (\\(.conclusion // .status))"\') || exit 1; [ -z "$out" ] || { echo "non-green or in-progress checks on main:"; echo "$out"; exit 1; }',
  runtime: { shell: "sh" },
});

// Zero unresolved review threads across the last 20 merged PRs.
// reviewThreads(first:100) may truncate — a truncated page counts as a
// failure (conservative: we cannot verify what we cannot see).
const reviewDebt = new ShellStep(repoHealth, "review-debt", {
  command:
    "# shellcheck disable=SC2016\n" +
    "count=$(gh api graphql -f query='query($owner:String!,$name:String!){repository(owner:$owner,name:$name){pullRequests(first:20,states:MERGED,orderBy:{field:CREATED_AT,direction:DESC}){nodes{reviewThreads(first:100){pageInfo{hasNextPage}nodes{isResolved}}}}}}' -F owner='{owner}' -F name='{repo}' --jq '([.data.repository.pullRequests.nodes[].reviewThreads.nodes[]|select(.isResolved==false)]|length) + ([.data.repository.pullRequests.nodes[].reviewThreads.pageInfo.hasNextPage|select(.)]|length)') || exit 1; [ \"$count\" = \"0\" ] || { echo \"unresolved threads or truncated thread pages: $count\"; exit 1; }",
  runtime: { shell: "sh" },
});

// No remote branches left behind by merged PRs. Each remote head is
// checked against same-repo merged PRs — exact branch match, fork heads
// cannot collide, and there is no merged-PR pagination window.
const staleBranches = new ShellStep(repoHealth, "stale-branches", {
  command:
    'if ! heads=$(git ls-remote --heads origin); then echo "ls-remote failed"; exit 1; fi; if ! owner=$(gh repo view --json owner --jq \'.owner.login\'); then echo "repo query failed"; exit 1; fi; stale=""; for b in $(echo "$heads" | sed \'s|.*refs/heads/||\'); do if [ "$b" != "main" ]; then if ! n=$(gh pr list --head "$owner:$b" --state merged --json number --jq length); then echo "pr query failed for $b"; exit 1; fi; if [ "$n" -gt 0 ]; then stale="$stale $b"; fi; fi; done; [ -z "$stale" ] || { echo "stale branches:$stale"; exit 1; }',
  runtime: { shell: "sh" },
});

// Non-green or in-progress checks from non-Actions apps on main's HEAD
// (SonarCloud, Socket, etc.) — reported for visibility, never gating:
// external app checks are flaky by nature, so a red one must not fail
// the pipeline. main-green above gates on GitHub Actions checks only.
// Same latest-per-name rule: a superseded failure is not the current state.
const externalChecks = new ShellStep(repoHealth, "external-checks", {
  command:
    'if ! out=$(gh api --paginate --slurp \'repos/{owner}/{repo}/commits/main/check-runs?per_page=100\' | jq -r \'map(.check_runs) | add | group_by(.name) | map(last)[] | select(.app.slug != "github-actions") | select(.conclusion != "success" and .conclusion != "skipped" and .conclusion != "neutral") | "\\((.app.slug|gsub("[\\\\x00-\\\\x1f\\\\x7f]";"")))\\t\\(.conclusion // .status)\\t\\((.name|gsub("[\\\\x00-\\\\x1f\\\\x7f]";"")))"\'); then echo "check-runs query failed — report skipped"; exit 0; fi; if [ -z "$out" ]; then echo "all non-Actions checks on main are green"; else echo "non-Actions checks not green on main (reported, not gating):"; echo "$out"; fi',
  runtime: { shell: "sh" },
});

// Zero open dependabot alerts (--paginate covers all pages). The alerts
// endpoint needs the vulnerability-alerts token scope, which is not yet
// a stable GITHUB_TOKEN permission — provision REPO_HEALTH_TOKEN (a PAT
// or GitHub App token with dependabot-alerts read) to enable it; until
// then a permission failure degrades to a warning. Other failures still
// fail the check.
const dependabotAlerts = new ShellStep(repoHealth, "dependabot-alerts", {
  command:
    '[ -z "$REPO_HEALTH_TOKEN" ] || export GH_TOKEN="$REPO_HEALTH_TOKEN"; ' +
    'out=$(gh api --paginate \'repos/{owner}/{repo}/dependabot/alerts?state=open\' --jq \'.[].number\' 2>&1) || { if echo "$out" | grep -qi "not accessible\\|403"; then if [ -n "$REPO_HEALTH_TOKEN" ]; then echo "REPO_HEALTH_TOKEN cannot read dependabot alerts — check its scopes (vulnerability-alerts read) or remove the secret"; exit 1; fi; echo "::warning::GITHUB_TOKEN cannot read dependabot alerts (needs the vulnerability-alerts scope); check skipped"; exit 0; fi; echo "$out"; exit 1; }; [ -z "$out" ] || { echo "open dependabot alerts:"; echo "$out"; exit 1; }',
  runtime: { shell: "sh", secrets: ["REPO_HEALTH_TOKEN"] },
});

// Open code-scanning alerts — every analysis tool that uploads SARIF to
// the repo lands in one feed: CodeQL, Scorecard and zizmor. Without this
// check, "one or more analysis tools are reporting problems" only ever
// reaches the GitHub notification, never the doctor run.
// A 403 means the token cannot read code scanning (needs
// security-events: read) — that degrades to a warning, like the
// dependabot check above.
const codeScanningAlerts = new ShellStep(repoHealth, "code-scanning-alerts", {
  command:
    'out=$(gh api --paginate \'repos/{owner}/{repo}/code-scanning/alerts?state=open\' --jq \'.[] | "\\(.number)\\t\\(.tool.name)\\t\\(.rule.security_severity_level // .rule.severity // "-")\\t\\(.rule.id)\\t\\(.most_recent_instance.location.path):\\(.most_recent_instance.location.start_line)"\' 2>&1) || { if echo "$out" | grep -qi "rate limit"; then echo "$out"; echo "::error::GitHub API rate limit — code-scanning alerts NOT checked"; exit 1; fi; if echo "$out" | grep -qiE "not accessible|403|410|not enabled"; then echo "::warning::GITHUB_TOKEN cannot read code-scanning alerts (needs the security-events: read scope, and code scanning enabled); check skipped"; exit 0; fi; echo "$out"; exit 1; }; [ -z "$out" ] || { echo "open code-scanning alerts:"; echo "$out"; exit 1; }',
  runtime: { shell: "sh" },
});

// The tools banner on the Security page — GitHub's summary of the health
// of every code-scanning configuration in the repo ("Code scanning: one
// or more analysis tools are reporting problems. Scorecard and zizmor are
// reporting warnings"). The banner is driven by the CONFIGURATIONS, not by
// the alerts: a scanner that stopped running leaves its configuration
// behind, GitHub calls it stale, and the page keeps naming the tool even
// though every one of its alerts is dismissed or fixed.
//
// The alert check above cannot see that — it only counts open alerts, and
// a stale configuration has none. This check reconciles the two sides: for
// every tool with a configuration, its most recent analysis must still be
// recent and error-free. A tool whose configuration went stale is exactly
// what the banner names.
//
// The stale configuration is cured either way, and GitHub documents both:
// re-run the analysis (the tool reports again and the configuration is
// current) or delete the stale configuration from the tool status page.
//
// A tool the repo no longer runs cannot report again, so its stale
// configuration has to be deleted — that is reported, not failed: the
// deletion is a one-time cleanup of GitHub state, and the page keeps
// naming the tool until someone does it.
const codeScanningTools = new ShellStep(repoHealth, "code-scanning-tools", {
  command:
    'now=$(date -u +%s); out=$(gh api --paginate \'repos/{owner}/{repo}/code-scanning/analyses?per_page=100\' 2>&1 | jq -rs --argjson now "$now" \'map(.) | add | group_by(.tool.name) | map(max_by(.created_at)) | map({tool: .tool.name, created: .created_at, age: (((($now - (.created_at | fromdateiso8601)) / 86400) | floor)), error: (.error // "")}) | .[] | if (.age > 14 or .error != "") then "STALE\\t\\(.tool)\\tlast analysis \\(.created) (\\(.age) days ago)\\(if .error != "" then " — failed: \\(.error)" else "" end)" else "OK\\t\\(.tool)\\tlast analysis \\(.created) (\\(.age) days ago)" end\' 2>&1) || { if echo "$out" | grep -qiE "not accessible|403|410|not enabled"; then echo "::warning::GITHUB_TOKEN cannot read code-scanning analyses (needs the security-events: read scope); check skipped"; exit 0; fi; echo "$out"; exit 1; }; stale=$(printf "%s\\n" "$out" | grep "^STALE" || true); [ -z "$stale" ] || { echo "code-scanning tools whose configuration is stale:"; printf "%s\\n" "$stale" | sed "s/^STALE\\t/  /"; echo "::error::a stale code-scanning configuration keeps the GitHub Security banner up — re-run the analysis (make the tool report again) or delete the stale configuration"; exit 1; }; printf "%s\\n" "$out" | sed "s/^OK\\t/  /"',
  runtime: { shell: "sh" },
});

// Open secret-scanning alerts — the Secret scanning section of the
// repository's Security page. The repo has secret scanning enabled with
// push protection; a leaked credential in a commit is the one finding
// that must never wait for a human to open the page. A token without the
// scope degrades to a warning, like the checks above.
const secretScanningAlerts = new ShellStep(
  repoHealth,
  "secret-scanning-alerts",
  {
    // Reading secret-scanning alerts needs a token with the
    // secret-scanning-alerts scope — the GITHUB_TOKEN cannot be granted
    // it, so REPO_HEALTH_TOKEN provides it (the same secret the dependabot
    // check uses). Without the secret the check warns and skips; it never
    // claims the repo is clean.
    command:
      '[ -z "$REPO_HEALTH_TOKEN" ] || export GH_TOKEN="$REPO_HEALTH_TOKEN"; ' +
      "failed=0; " +
      'out=$(gh api --paginate \'repos/{owner}/{repo}/secret-scanning/alerts?state=open\' --jq \'.[] | "\\(.number)\\t\\(.resolution // "-")\\t\\(.secret_type_display_name // .secret_type)\\t\\(.html_url)"\' 2>&1) || { if echo "$out" | grep -qi "rate limit"; then echo "$out"; echo "::error::GitHub API rate limit — secret-scanning alerts NOT checked"; exit 1; fi; if echo "$out" | grep -qiE "not accessible|403|404"; then if [ -n "$REPO_HEALTH_TOKEN" ]; then echo "REPO_HEALTH_TOKEN cannot read secret-scanning alerts — check its scopes (secret-scanning-alerts read) or remove the secret"; exit 1; fi; echo "::warning::no token with the secret-scanning-alerts scope (REPO_HEALTH_TOKEN) — secret-scanning alerts NOT checked"; exit 0; fi; echo "$out"; exit 1; }; ' +
      '[ -z "$out" ] || { echo "open secret-scanning alerts:"; echo "$out"; failed=1; }; ' +
      // Push protection is a separate state from the alert list — with it
      // disabled the next commit can still leak a credential.
      "prot=$(gh api 'repos/{owner}/{repo}' --jq '.security_and_analysis.secret_scanning_push_protection.status // \"unknown\"' 2>/dev/null || echo unknown); " +
      '[ "$prot" = "enabled" ] || { echo "::error::secret scanning push protection is $prot (expected enabled)"; failed=1; }; ' +
      "exit $failed",
    runtime: { shell: "sh", secrets: ["REPO_HEALTH_TOKEN"] },
  },
);

// Advisories THIS repository published — the Security advisories section
// of the Security page (sverka publishes the packages, so an open
// advisory on one of them is a real problem). Advisories that AFFECT our
// dependencies are the dependabot alerts above. Only published
// advisories are on the page; drafts are not.
// Reading them needs a token with the repository-advisories scope —
// REPO_HEALTH_TOKEN provides it.
const publishedAdvisories = new ShellStep(repoHealth, "published-advisories", {
  command:
    '[ -z "$REPO_HEALTH_TOKEN" ] || export GH_TOKEN="$REPO_HEALTH_TOKEN"; ' +
    'out=$(gh api --paginate \'repos/{owner}/{repo}/security-advisories\' --jq \'.[] | select(.state == "published") | "\\(.ghsa_id)\\t\\(.severity)\\t\\(.summary)"\' 2>&1) || { if echo "$out" | grep -qi "rate limit"; then echo "$out"; echo "::error::GitHub API rate limit — published advisories NOT checked"; exit 1; fi; if echo "$out" | grep -qiE "not accessible|403"; then if [ -n "$REPO_HEALTH_TOKEN" ]; then echo "REPO_HEALTH_TOKEN cannot read repository advisories — check its scopes (repository-advisories read) or remove the secret"; exit 1; fi; echo "::warning::no token with the repository-advisories scope (REPO_HEALTH_TOKEN) — published advisories NOT checked"; exit 0; fi; echo "$out"; exit 1; }; ' +
    '[ -z "$out" ] || { echo "open published advisories:"; echo "$out"; exit 1; }',
  runtime: { shell: "sh", secrets: ["REPO_HEALTH_TOKEN"] },
});

// zizmor on the workflows — the same gate the ci pipeline runs per PR,
// repeated here so the doctor sees it on main (and nightly). zizmor
// does not upload SARIF, so its findings never reach the code-scanning
// feed the check above reads.
// shell: sh is required locally — the host driver spawns command[0]
// directly when no shell is set, so a bare "if" would never reach a shell.
const zizmorHealth = new ShellStep(repoHealth, "zizmor", {
  command: zizmorCommand(),
  runtime: { shell: "sh" },
});

// zizmor's findings have to reach the code-scanning feed, or the tool's
// configuration goes stale: GitHub marks a configuration stale once the
// tool stops reporting, and the Security page then keeps naming zizmor
// ("Scorecard and zizmor are reporting warnings") with nothing behind it.
//
// The report spec lowers to the upload-sarif action, and the compiler
// grants security-events: write to the job that uses it — the pipeline
// itself stays at read, so the other checks keep their narrower grant.
// The gate is the zizmor step above; this one only writes the report
// (its exit code is zizmor's, and the findings must not keep the upload
// from happening).
const zizmorSarif = new ShellStep(repoHealth, "zizmor-sarif", {
  command:
    "mkdir -p .sverka; " +
    "if command -v zizmor >/dev/null 2>&1; then " +
    "zizmor --format sarif .github/workflows/ > .sverka/zizmor.sarif; " +
    "else " +
    `pipx run --spec zizmor==${ZIZMOR_VERSION} zizmor --format sarif .github/workflows/ > .sverka/zizmor.sarif; ` +
    "fi; true",
  runtime: { shell: "sh" },
  reports: [{ type: "sarif", path: ".sverka/zizmor.sarif" }],
});

// Informational: prints currently open PRs (always passes).
const openPrs = new ShellStep(repoHealth, "open-prs", {
  command:
    "gh pr list --state open --limit 100 --json number,title,author --jq '.[] | \"#\\(.number) \\(.title) (@\\(.author.login))\"' || true",
  runtime: { shell: "sh" },
});

const healthRoots = [
  mainGreen.node.id,
  externalChecks.node.id,
  reviewDebt.node.id,
  staleBranches.node.id,
  dependabotAlerts.node.id,
  codeScanningAlerts.node.id,
  codeScanningTools.node.id,
  secretScanningAlerts.node.id,
  publishedAdvisories.node.id,
  zizmorHealth.node.id,
  zizmorSarif.node.id,
  openPrs.node.id,
];

// On-demand: `sverka run --entry repo-health/check`.
export const repoHealthCheck = new Entry(repoHealth, "check", {
  trigger: manual(),
  roots: healthRoots,
});

// Nightly sweep — compiles to `on: schedule` in the generated workflow.
export const repoHealthNightly = new Entry(repoHealth, "nightly", {
  trigger: schedule("17 6 * * *"),
  roots: healthRoots,
});

export default proj;
