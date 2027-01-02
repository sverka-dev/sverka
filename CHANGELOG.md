## 0.2.57 (2027-01-02)

### 🚀 Features

- **preset-node:** the canonical node pipeline as one factory — Spec 58 composition ([#478](https://github.com/sverka-dev/sverka/pull/478))

### ❤️ Thank You

- Devin AI
- Petr Plenkov @ThePlenkov

## 0.2.56 (2027-01-02)

### 🚀 Features

- **ci:** onboarding e2e gate — init --detect && sverka run green on three consumer shapes ([#475](https://github.com/sverka-dev/sverka/pull/475))
- **cli:** init closes the validation loop — load the generated config, print what will run ([#476](https://github.com/sverka-dev/sverka/pull/476))

### ❤️ Thank You

- Devin AI
- Petr Plenkov @ThePlenkov

## 0.2.55 (2027-01-02)

### 🚀 Features

- **cli:** init runs the package-manager install — a declared dep must resolve ([#473](https://github.com/sverka-dev/sverka/pull/473), [#471](https://github.com/sverka-dev/sverka/issues/471))

### ❤️ Thank You

- Devin AI
- Petr Plenkov @ThePlenkov

## 0.2.54 (2027-01-02)

### 🚀 Features

- **cli:** detect mirrors nx targetDefaults into step edges ([#474](https://github.com/sverka-dev/sverka/pull/474), [#472](https://github.com/sverka-dev/sverka/issues/472))

### ❤️ Thank You

- Devin AI
- Petr Plenkov @ThePlenkov

## 0.2.53 (2027-01-01)

### 🚀 Features

- **cli:** init scaffolds consumer hygiene — gitignore for .sverka/ + no-new lint header ([#469](https://github.com/sverka-dev/sverka/pull/469), [#464](https://github.com/sverka-dev/sverka/issues/464), [#465](https://github.com/sverka-dev/sverka/issues/465))

### 🩹 Fixes

- **ci:** probe published tarballs in parallel — worst case is one deadline, not N ([#470](https://github.com/sverka-dev/sverka/pull/470), [#468](https://github.com/sverka-dev/sverka/issues/468))

### ❤️ Thank You

- Devin AI
- Petr Plenkov @ThePlenkov

## 0.2.52 (2026-12-31)

### 🩹 Fixes

- **cli:** @sverka/cli manifest carries repository — provenance validation requires it ([#467](https://github.com/sverka-dev/sverka/pull/467))

### ❤️ Thank You

- Devin AI
- Petr Plenkov @ThePlenkov

## 0.2.51 (2026-12-31)

### 🩹 Fixes

- **cli:** doctor reads remote URLs from git config — insteadOf rewriting masks github.com ([#466](https://github.com/sverka-dev/sverka/pull/466))

### ❤️ Thank You

- Devin AI
- Petr Plenkov @ThePlenkov

## 0.2.50 (2026-12-31)

### 🚀 Features

- **cli:** @sverka/cli scoped alias — revive the namespace package in the release cycle ([#453](https://github.com/sverka-dev/sverka/pull/453), [#319](https://github.com/sverka-dev/sverka/issues/319))
- **cli:** sverka doctor repo-config checks — verify the merge doctrine ([#457](https://github.com/sverka-dev/sverka/pull/457))
- **cli:** stream step progress to stderr in structured formats ([#462](https://github.com/sverka-dev/sverka/pull/462))
- **compiler:** job fusion — group hint compiles steps into one CI job ([#445](https://github.com/sverka-dev/sverka/pull/445))
- **compiler:** job fusion for the gitlab target — parity with github ([#450](https://github.com/sverka-dev/sverka/pull/450))

### 🩹 Fixes

- **ci:** unblock the release pipeline — bot pushes cannot pass protection ([#463](https://github.com/sverka-dev/sverka/pull/463))
- **cli:** engines.node is a compatibility floor, not a version pin ([#461](https://github.com/sverka-dev/sverka/pull/461))
- **compiler:** namespace job hints through call expansion — closes #451 ([#454](https://github.com/sverka-dev/sverka/pull/454), [#451](https://github.com/sverka-dev/sverka/issues/451))
- **compiler:** reject cache-divergent job groups in the github target — closes #449 ([#456](https://github.com/sverka-dev/sverka/pull/456), [#449](https://github.com/sverka-dev/sverka/issues/449))
- **deps:** override minimatch to 11.0.31 — close GHSA-p9q2-3w37-w9wr ([#446](https://github.com/sverka-dev/sverka/pull/446))
- **deps:** override @isaacs/nonrecursive-glob-match — close GHSA-69rp-mmxg-f33g ([#458](https://github.com/sverka-dev/sverka/pull/458))
- **sdk,verification:** package-manager precedence by root proximity — pilot item 4 ([#459](https://github.com/sverka-dev/sverka/pull/459))

### ❤️ Thank You

- Devin AI
- Petr Plenkov @ThePlenkov

## 0.2.49 (2026-12-01)

### 🚀 Features

- **specs:** adopt bro KEY-N spec facade + mesh rig pin (sv-kxqx) ([#440](https://github.com/sverka-dev/sverka/pull/440))

### ❤️ Thank You

- Devin AI @devin-ai-integration[bot]
- Petr Plenkov

## 0.2.48 (2026-10-22)

### 🩹 Fixes

- **website:** make the typecheck standalone on a clean checkout ([#418](https://github.com/sverka-dev/sverka/pull/418))

### ❤️ Thank You

- omp
- Petr Plenkov @ThePlenkov

## 0.2.47 (2026-10-22)

### 🚀 Features

- **arena:** keepWorkspace — keep the run workspace and report its path ([#417](https://github.com/sverka-dev/sverka/pull/417))

### 🩹 Fixes

- **website:** make the typecheck runnable standalone ([#414](https://github.com/sverka-dev/sverka/pull/414))

### ❤️ Thank You

- omp
- Petr Plenkov @ThePlenkov

## 0.2.46 (2026-10-22)

### 🩹 Fixes

- **repo-health:** reconcile the code-scanning tools with the Security banner ([#411](https://github.com/sverka-dev/sverka/pull/411))

### ❤️ Thank You

- omp
- Petr Plenkov @ThePlenkov

## 0.2.45 (2026-10-22)

### 🩹 Fixes

- **test:** disable vitest fsModuleCache — shared .vitest-cache races under parallel nx targets ([#412](https://github.com/sverka-dev/sverka/pull/412))

### ❤️ Thank You

- Petr Plenkov @ThePlenkov

## 0.2.44 (2026-10-22)

### 🚀 Features

- **arena:** migrate @agentclientprotocol/sdk to 2.x ([#408](https://github.com/sverka-dev/sverka/pull/408))

### 🩹 Fixes

- **release:** give the tarball probe ten minutes, not three ([#405](https://github.com/sverka-dev/sverka/pull/405))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- omp
- Petr Plenkov @ThePlenkov

## 0.2.43 (2026-10-22)

### 🩹 Fixes

- **arena:** a cell's runId comes from its content, so a retry is idempotent ([#404](https://github.com/sverka-dev/sverka/pull/404))

### ❤️ Thank You

- omp
- Petr Plenkov @ThePlenkov

## 0.2.42 (2026-10-22)

### 🩹 Fixes

- **release:** give the tarball probe the time the registry needs ([#399](https://github.com/sverka-dev/sverka/pull/399))
- **release:** the lockfile refresh needs bun 1.4.3, not 1.4.0 ([#401](https://github.com/sverka-dev/sverka/pull/401))
- **repo-health:** the main-green check must work outside Actions ([#400](https://github.com/sverka-dev/sverka/pull/400))

### ❤️ Thank You

- omp
- Petr Plenkov @ThePlenkov

## 0.2.41 (2026-10-22)

### 🩹 Fixes

- **arena:** the index update is a compare-and-swap, not a last-writer-wins write ([#398](https://github.com/sverka-dev/sverka/pull/398))
- **release:** refresh bun.lock with the released versions ([#397](https://github.com/sverka-dev/sverka/pull/397))

### ❤️ Thank You

- omp
- Petr Plenkov @ThePlenkov

## 0.2.40 (2026-10-22)

### 🩹 Fixes

- **compiler:** emit actions/checkout v7 in the generated workflows ([#395](https://github.com/sverka-dev/sverka/pull/395))

### ❤️ Thank You

- omp
- Petr Plenkov @ThePlenkov

## 0.2.39 (2026-10-22)

### 🩹 Fixes

- **arena:** percent-encode plugin names in every combo label ([#394](https://github.com/sverka-dev/sverka/pull/394))

### ❤️ Thank You

- omp
- Petr Plenkov @ThePlenkov

## 0.2.38 (2026-10-22)

### 🩹 Fixes

- **arena:** preflight the traces and the result path before writing ([#393](https://github.com/sverka-dev/sverka/pull/393))

### ❤️ Thank You

- omp
- Petr Plenkov @ThePlenkov

## 0.2.37 (2026-10-21)

### 🩹 Fixes

- **repo-health:** the doctor covers the whole Security page ([#392](https://github.com/sverka-dev/sverka/pull/392))

### ❤️ Thank You

- omp
- Petr Plenkov @ThePlenkov

## 0.2.36 (2026-10-21)

### 🩹 Fixes

- **release:** retry the publish and verify the tarball is fetchable ([#390](https://github.com/sverka-dev/sverka/pull/390))
- **workflow:** make the placeholder substitution linear ([#391](https://github.com/sverka-dev/sverka/pull/391))

### ❤️ Thank You

- omp
- Petr Plenkov @ThePlenkov

## 0.2.35 (2026-10-21)

### 🩹 Fixes

- **repo-health:** the doctor now sees the analysis tools ([#389](https://github.com/sverka-dev/sverka/pull/389))

### ❤️ Thank You

- omp
- Petr Plenkov @ThePlenkov

## 0.2.34 (2026-10-21)

### 🩹 Fixes

- **workflow:** give the workflow tests a 30s timeout ([#388](https://github.com/sverka-dev/sverka/pull/388))

### ❤️ Thank You

- omp
- Petr Plenkov @ThePlenkov

## 0.2.33 (2026-10-21)

### 🩹 Fixes

- **cli:** make the hub package an optional dependency ([#387](https://github.com/sverka-dev/sverka/pull/387))
- **release:** publish only the packages nx release versions ([#386](https://github.com/sverka-dev/sverka/pull/386))

### ❤️ Thank You

- omp
- Petr Plenkov @ThePlenkov

## 0.2.32 (2026-10-21)

### 🩹 Fixes

- **cli:** anchor the file-access suppression to the tainted argument ([#385](https://github.com/sverka-dev/sverka/pull/385))

### ❤️ Thank You

- omp
- Petr Plenkov @ThePlenkov

## 0.2.31 (2026-10-21)

### 🩹 Fixes

- **security:** acknowledge the two open code-scanning alerts ([#379](https://github.com/sverka-dev/sverka/pull/379))

### ❤️ Thank You

- omp
- Petr Plenkov @ThePlenkov

## 0.2.30 (2026-10-21)

### 🩹 Fixes

- **arena:** disable git credential prompts, redact creds in URLs ([#378](https://github.com/sverka-dev/sverka/pull/378))
- **repo-health:** judge the latest check-run per check name, not every run ([#381](https://github.com/sverka-dev/sverka/pull/381))

### ❤️ Thank You

- omp
- Petr Plenkov @ThePlenkov

## 0.2.29 (2026-10-21)

### 🩹 Fixes

- **ci:** exclude own check suite in repo-health main-green gate ([#358](https://github.com/sverka-dev/sverka/pull/358))
- **ci:** unblock the format gate and give process-driven tests headroom ([#377](https://github.com/sverka-dev/sverka/pull/377))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- omp
- Petr Plenkov @ThePlenkov

## 0.2.28 (2026-10-10)

### 🩹 Fixes

- **playground:** scanner operand-tracking for regex-vs-division edges ([#343](https://github.com/sverka-dev/sverka/pull/343))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.2.27 (2026-10-10)

### 🩹 Fixes

- **bro:** spawn devin workers non-interactive ([#357](https://github.com/sverka-dev/sverka/pull/357))
- **playground:** fail fast on malformed nested step calls in toSverkaConfig ([#328](https://github.com/sverka-dev/sverka/pull/328))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.2.26 (2026-10-10)

### 🚀 Features

- **arena:** results registry + leaderboard + task packs (spec 56) ([#329](https://github.com/sverka-dev/sverka/pull/329))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.2.25 (2026-10-10)

### 🚀 Features

- **hub:** remote run hub — shared cache, run history, dashboard (spec 55) ([#342](https://github.com/sverka-dev/sverka/pull/342))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.2.24 (2026-10-09)

### 🚀 Features

- **gitlab:** agentic workflows — triggers, safe-apply, agent drivers (spec 54) ([#336](https://github.com/sverka-dev/sverka/pull/336))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.2.23 (2026-10-09)

### 🚀 Features

- **runtime:** hosted-engine worker contract + bootstrap-job docs (spec 57) ([#355](https://github.com/sverka-dev/sverka/pull/355))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.2.22 (2026-10-08)

### 🩹 Fixes

- **playground:** drop contextual keywords from NON_OPERAND_WORDS ([#349](https://github.com/sverka-dev/sverka/pull/349))

### ❤️ Thank You

- Petr Plenkov @ThePlenkov

## 0.2.21 (2026-10-08)

### 🚀 Features

- **website:** docs 'Run' affordance via playground embed (spec 53.4) ([#340](https://github.com/sverka-dev/sverka/pull/340))

### 🩹 Fixes

- **playground:** ignore run results after dispose() ([#348](https://github.com/sverka-dev/sverka/pull/348))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.2.20 (2026-10-08)

### 🚀 Features

- **playground:** share-link size bounds on decode (spec 53.3) ([#339](https://github.com/sverka-dev/sverka/pull/339))

### ❤️ Thank You

- Petr Plenkov @ThePlenkov

## 0.2.19 (2026-10-08)

### 🚀 Features

- **cli:** sverka.run/v1 tag on --format json + field-set snapshot pin (spec 53.1) ([#338](https://github.com/sverka-dev/sverka/pull/338))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.2.18 (2026-10-08)

### 🩹 Fixes

- **reporter:** scope findings collection by run identity, not mtime ([#335](https://github.com/sverka-dev/sverka/pull/335))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.2.17 (2026-10-08)

### 🩹 Fixes

- **playground:** bound template nesting depth in scanner ([#327](https://github.com/sverka-dev/sverka/pull/327))

### ❤️ Thank You

- Petr Plenkov @ThePlenkov

## 0.2.16 (2026-10-07)

### 🚀 Features

- **cli:** zero-config sverka run + --report flag (spec 53) ([#326](https://github.com/sverka-dev/sverka/pull/326))

### ❤️ Thank You

- Petr Plenkov @ThePlenkov

## 0.2.15 (2026-10-07)

### 🚀 Features

- **cli:** sverka view opens latest run report (spec 53) ([#325](https://github.com/sverka-dev/sverka/pull/325))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.2.14 (2026-10-07)

### 🚀 Features

- **playground:** examples gallery + ShellStep demo stub (spec 53.6) ([#322](https://github.com/sverka-dev/sverka/pull/322))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.2.13 (2026-10-07)

### 🚀 Features

- **playground:** toSverkaConfig transpile (spec 53.5) ([#321](https://github.com/sverka-dev/sverka/pull/321))
- **run:** per-run report artifacts + report tail (spec 53.1) ([#317](https://github.com/sverka-dev/sverka/pull/317))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.2.12 (2026-10-07)

### 🚀 Features

- **playground:** mountRunner embed API (spec 53.4) ([#320](https://github.com/sverka-dev/sverka/pull/320))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.2.11 (2026-10-07)

### 🚀 Features

- **playground:** share links via #c= fragment (spec 53.3) ([#318](https://github.com/sverka-dev/sverka/pull/318))
- **run:** sverka run --watch (spec 53.2) ([#324](https://github.com/sverka-dev/sverka/pull/324))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.2.10 (2026-10-06)

### 🩹 Fixes

- resolve @sverka/* from src to kill the dist/ read race ([#314](https://github.com/sverka-dev/sverka/pull/314))
- **compiler:** fail or inline env/secrets refs in job-level if conditions ([#313](https://github.com/sverka-dev/sverka/pull/313))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.2.9 (2026-10-06)

### 🚀 Features

- **compiler:** scope runtime.env/secrets to GH step env, not job env ([#312](https://github.com/sverka-dev/sverka/pull/312))

### ❤️ Thank You

- Petr Plenkov @ThePlenkov

## 0.2.8 (2026-10-06)

### 🩹 Fixes

- **sonar:** move NOSONAR markers onto the flagged callee lines ([#311](https://github.com/sverka-dev/sverka/pull/311))

### ❤️ Thank You

- Petr Plenkov @ThePlenkov

## 0.2.7 (2026-10-06)

### 🩹 Fixes

- **compiler:** secret inputs out of dispatch inputs + pipeline bootstrap opt-out ([#304](https://github.com/sverka-dev/sverka/pull/304))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.2.6 (2026-10-06)

### 🩹 Fixes

- **runtime,reporter:** mask secrets in captured output; keep truncation marker ([#302](https://github.com/sverka-dev/sverka/pull/302))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.2.5 (2026-10-06)

### 🩹 Fixes

- **workflow:** structural kind markers for dual-package installs ([#301](https://github.com/sverka-dev/sverka/pull/301))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.2.4 (2026-10-06)

### 🚀 Features

- **reporter:** ANSI colors + captured step output in text renderer ([#300](https://github.com/sverka-dev/sverka/pull/300))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.2.3 (2026-10-04)

### 🚀 Features

- **cli:** text output is the default for sverka run ([#299](https://github.com/sverka-dev/sverka/pull/299))
- **repo-health:** report non-Actions check failures on main ([#298](https://github.com/sverka-dev/sverka/pull/298))

### ❤️ Thank You

- Petr Plenkov @ThePlenkov

## 0.2.2 (2026-10-04)

### 🩹 Fixes

- include create-sverka in nx release projects ([#297](https://github.com/sverka-dev/sverka/pull/297))

### ❤️ Thank You

- Petr Plenkov @ThePlenkov

## 0.2.1 (2026-10-04)

### 🚀 Features

- add create-sverka scaffold shim ([#296](https://github.com/sverka-dev/sverka/pull/296))

### ❤️ Thank You

- Petr Plenkov @ThePlenkov

## 0.2.0 (2026-10-04)

### 🚀 Features

- **ci:** repo-health pipeline — gh-based GitHub project checks ([#293](https://github.com/sverka-dev/sverka/pull/293))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.1.35 (2026-10-03)

### 🚀 Features

- **arena:** opt-in unshareNet network isolation for checks ([#291](https://github.com/sverka-dev/sverka/pull/291))

### 🩹 Fixes

- **website:** scrub host paths and ANSI-split leaks from benchmark artifacts ([#290](https://github.com/sverka-dev/sverka/pull/290))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.1.34 (2026-10-03)

### 🚀 Features

- **arena:** bwrap sandbox for task checks ([#289](https://github.com/sverka-dev/sverka/pull/289))

### ❤️ Thank You

- Petr Plenkov @ThePlenkov

## 0.1.33 (2026-10-03)

### 🩹 Fixes

- **storage:** harden snapshot validation, permissions, and tmp cleanup ([#287](https://github.com/sverka-dev/sverka/pull/287))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.1.32 (2026-10-02)

### 🩹 Fixes

- **reporter,arena:** split drawer log panels; scrub check env ([#288](https://github.com/sverka-dev/sverka/pull/288))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.1.31 (2026-10-02)

### 🩹 Fixes

- **arena:** redirect HOME so host user skills don't leak into benchmark cells ([#286](https://github.com/sverka-dev/sverka/pull/286))
- **website:** case detail renders for trace-only cases ([#285](https://github.com/sverka-dev/sverka/pull/285))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.1.30 (2026-10-02)

### 🩹 Fixes

- **website:** benchmark pages work on static hosting ([#284](https://github.com/sverka-dev/sverka/pull/284))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.1.29 (2026-10-02)

### 🩹 Fixes

- **deps:** scope brace-expansion override per consumer line ([#282](https://github.com/sverka-dev/sverka/pull/282))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.1.28 (2026-10-02)

### 🚀 Features

- **arena:** aggregate report — whole run matrix as one sverka report ([#276](https://github.com/sverka-dev/sverka/pull/276))
- **website:** migrate site to sverka.dev on Cloudflare Workers — fixes docs navigation ([#272](https://github.com/sverka-dev/sverka/pull/272))

### 🩹 Fixes

- **website:** emit root index.html — sverka.dev / was 404 ([#273](https://github.com/sverka-dev/sverka/pull/273))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.1.27 (2026-09-30)

### 🚀 Features

- **report:** unified step inspector — findings+logs, layout-aware docking ([#269](https://github.com/sverka-dev/sverka/pull/269))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.1.26 (2026-09-30)

### 🚀 Features

- **report:** step-details drawer with logs on any-view click ([#267](https://github.com/sverka-dev/sverka/pull/267))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.1.25 (2026-09-30)

### 🚀 Features

- **report:** show failed-step reason in findings table ([#266](https://github.com/sverka-dev/sverka/pull/266))
- **website:** minimal /pipeline-reports/ index page ([#263](https://github.com/sverka-dev/sverka/pull/263))

### 🩹 Fixes

- **ci:** ignore generated website/content in format:check ([#265](https://github.com/sverka-dev/sverka/pull/265))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.1.24 (2026-09-30)

### 🚀 Features

- **reporter:** DAG polish — LR/TB toggle, minimap, edge hover highlight ([#262](https://github.com/sverka-dev/sverka/pull/262))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.1.23 (2026-09-30)

### 🚀 Features

- **arena:** real per-step timings in agent traces ([#261](https://github.com/sverka-dev/sverka/pull/261))
- **website:** bake fumadocs search index as a static asset ([#259](https://github.com/sverka-dev/sverka/pull/259))

### 🩹 Fixes

- **website:** drop docs:arena from build — arena results are committed snapshots ([#258](https://github.com/sverka-dev/sverka/pull/258))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.1.22 (2026-09-29)

### 🚀 Features

- **website:** rebuild site on TanStack Start + fumadocs ([#257](https://github.com/sverka-dev/sverka/pull/257))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.1.21 (2026-09-29)

### 🚀 Features

- **arena:** render agent traces as sverka reports (dogfooding) ([#256](https://github.com/sverka-dev/sverka/pull/256))
- **website:** /arena/ results page ([#254](https://github.com/sverka-dev/sverka/pull/254))
- **website:** wire the arena workbench into the deployed site ([#255](https://github.com/sverka-dev/sverka/pull/255))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.1.20 (2026-09-29)

### 🚀 Features

- **cli:** compile --output-dir for multi-pipeline projects ([#250](https://github.com/sverka-dev/sverka/pull/250))

### ❤️ Thank You

- Petr Plenkov @ThePlenkov
- ThePlenkov

## 0.1.19 (2026-09-29)

### 🚀 Features

- **reporter:** ReactFlow-style DAG — dots grid, card nodes, curved edges ([#252](https://github.com/sverka-dev/sverka/pull/252))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.1.18 (2026-09-29)

### 🚀 Features

- **reporter:** zoomable, padded DAG viewport ([#251](https://github.com/sverka-dev/sverka/pull/251))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.1.17 (2026-09-29)

### 🚀 Features

- **reporter:** click a step in any view to filter its findings ([#248](https://github.com/sverka-dev/sverka/pull/248))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.1.16 (2026-09-29)

### 🚀 Features

- **reporter:** dagre layout for DAG view + strip ci/ namespace ([#244](https://github.com/sverka-dev/sverka/pull/244))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.1.15 (2026-09-29)

### 🚀 Features

- **reporter:** CI-grade HTML report — context, Gantt/DAG/Tree views ([#243](https://github.com/sverka-dev/sverka/pull/243))
- **website:** surface pipeline status in header, hero, sidebar top ([#231](https://github.com/sverka-dev/sverka/pull/231))

### 🩹 Fixes

- **ci:** checkout submodules in deploy-website workflow ([#230](https://github.com/sverka-dev/sverka/pull/230))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.1.14 (2026-09-28)

### 🚀 Features

- **ci:** supply-chain quality gates + dogfood self-run ([#228](https://github.com/sverka-dev/sverka/pull/228))
- **website:** live pipeline status page with real sverka runs ([#227](https://github.com/sverka-dev/sverka/pull/227))
- **website:** full HTML run reports on /pipeline/ ([#229](https://github.com/sverka-dev/sverka/pull/229))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov
- ThePlenkov

## 0.1.13 (2026-09-28)

### 🚀 Features

- **arena:** verification-suite dogfood fixture + task setup hook ([#226](https://github.com/sverka-dev/sverka/pull/226))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.1.12 (2026-09-28)

### 🩹 Fixes

- **arena:** read llmCallCount from the session DB ([#224](https://github.com/sverka-dev/sverka/pull/224))

### ❤️ Thank You

- Petr Plenkov @ThePlenkov

## 0.1.11 (2026-09-28)

### 🩹 Fixes

- **arena:** isolate agent env so plugin-off cells are truly off ([#223](https://github.com/sverka-dev/sverka/pull/223))

### ❤️ Thank You

- Petr Plenkov @ThePlenkov

## 0.1.10 (2026-09-28)

### 🚀 Features

- **arena:** dogfood config + user docs for sverka-arena ([#219](https://github.com/sverka-dev/sverka/pull/219))

### 🩹 Fixes

- **arena:** anchor fixture paths to the config file's directory ([#220](https://github.com/sverka-dev/sverka/pull/220))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.1.9 (2026-09-23)

### 🚀 Features

- **arena:** sverka-arena CLI — run, report, doctor ([#218](https://github.com/sverka-dev/sverka/pull/218))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.1.8 (2026-09-23)

### 🩹 Fixes

- replace backtracking step-ref regex with linear pattern ([#216](https://github.com/sverka-dev/sverka/pull/216))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov
- ThePlenkov

## 0.1.7 (2026-09-23)

### 🩹 Fixes

- **cli:** generated workflows set persist-credentials: false ([#214](https://github.com/sverka-dev/sverka/pull/214))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.1.6 (2026-09-23)

### 🚀 Features

- **workflow:** make Pipeline's Project scope optional ([#212](https://github.com/sverka-dev/sverka/pull/212))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov

## 0.1.5 (2026-09-23)

### 🩹 Fixes

- **arena:** drop published bin until the CLI is implemented ([#211](https://github.com/sverka-dev/sverka/pull/211))

### ❤️ Thank You

- Petr Plenkov @ThePlenkov

## 0.1.4 (2026-09-22)

### 🩹 Fixes

- **cli:** use module.registerHooks when available ([#207](https://github.com/sverka-dev/sverka/pull/207))

### ❤️ Thank You

- Petr Plenkov @ThePlenkov

## 0.1.3 (2026-09-22)

### 🚀 Features

- policy gate step + artifact import ordering fix ([#200](https://github.com/sverka-dev/sverka/pull/200))

### ❤️ Thank You

- Petr Plenkov @ThePlenkov
- ThePlenkov

## 0.1.2 (2026-09-21)

### 🚀 Features

- **compiler:** inject toolchain setup into generated GitHub workflows ([#196](https://github.com/sverka-dev/sverka/pull/196))

### 🩹 Fixes

- **cli:** report own package version for --version and MCP server ([#198](https://github.com/sverka-dev/sverka/pull/198))
- **release:** prefix publish dir with ./ to avoid git shorthand ([#194](https://github.com/sverka-dev/sverka/pull/194))

### ❤️ Thank You

- Petr Plenkov @ThePlenkov
- ThePlenkov

## 0.1.1 (2026-09-21)

### 🚀 Features

- Wave 0 — spec tree, monorepo scaffold, Gas City, website ([5e03d63](https://github.com/sverka-dev/sverka/commit/5e03d63))
- Wave 1 — core package ([7827892](https://github.com/sverka-dev/sverka/commit/7827892))
- Wave 2 — IR package (canonical plan schema and validation) ([cdee22f](https://github.com/sverka-dev/sverka/commit/cdee22f))
- Wave 1 — core package ([ac44528](https://github.com/sverka-dev/sverka/commit/ac44528))
- Wave 2 — IR package (canonical plan schema and validation) ([6394033](https://github.com/sverka-dev/sverka/commit/6394033))
- Wave 3 — runtime package (executor interfaces and scheduler) ([13a3d29](https://github.com/sverka-dev/sverka/commit/13a3d29))
- Wave 4 — runtime-host package (host process executor) ([7c7c9f9](https://github.com/sverka-dev/sverka/commit/7c7c9f9))
- Wave 5 — runtime-docker package (Docker executor) ([5038d7a](https://github.com/sverka-dev/sverka/commit/5038d7a))
- Wave 6 — planner package (discovery and plan synthesis) ([df244f8](https://github.com/sverka-dev/sverka/commit/df244f8))
- Wave 7 — findings package (normalization, fingerprints, baseline) ([86ad86c](https://github.com/sverka-dev/sverka/commit/86ad86c))
- Wave 8 — policy package (policy evaluation) ([2f89767](https://github.com/sverka-dev/sverka/commit/2f89767))
- Wave 9 — sdk package (public TypeScript API) ([5da05e5](https://github.com/sverka-dev/sverka/commit/5da05e5))
- Wave 10 — cli package (command-line interface) ([e6cf172](https://github.com/sverka-dev/sverka/commit/e6cf172))
- Wave 11 — checks package (check resolution and findings extraction) ([8b5da33](https://github.com/sverka-dev/sverka/commit/8b5da33))
- Wave 12 — compiler-github package (Plan IR to GitHub Actions YAML) ([2dc0c96](https://github.com/sverka-dev/sverka/commit/2dc0c96))
- Wave 13 — compiler-gitlab package (Plan IR to GitLab CI YAML) ([54d7784](https://github.com/sverka-dev/sverka/commit/54d7784))
- Wave 14 — website (sverka.dev Astro site with sitemap, SEO, 404) ([552f18f](https://github.com/sverka-dev/sverka/commit/552f18f))
- recover content from closed PRs #20 and #22 ([#20](https://github.com/sverka-dev/sverka/issues/20), [#22](https://github.com/sverka-dev/sverka/issues/22))
- add pre-alpha disclaimers and Cloudflare Pages deploy workflow ([77fb72f](https://github.com/sverka-dev/sverka/commit/77fb72f))
- PR stack resolution harness — formula, order, script ([ed5bf7d](https://github.com/sverka-dev/sverka/commit/ed5bf7d))
- add mayor nudge logic to PR stack resolve script ([39df5d7](https://github.com/sverka-dev/sverka/commit/39df5d7))
- port F-01 to F-16 core features from v0-n-docs to main ([#62](https://github.com/sverka-dev/sverka/pull/62))
- port F-17 to F-25 runtime features from v0-n-docs to main ([#63](https://github.com/sverka-dev/sverka/pull/63))
- port F-29 to F-49 advanced features from v0-n-docs to main ([#75](https://github.com/sverka-dev/sverka/pull/75))
- gc-watchdog Devin plugin with self-healing ([#78](https://github.com/sverka-dev/sverka/pull/78))
- port shell proxy API ($, shell) from v0-n-docs to main ([#77](https://github.com/sverka-dev/sverka/pull/77))
- v1 Wave 1 — CacheStore, RetryPolicy, RunEvent, GHA SHA pinning ([#122](https://github.com/sverka-dev/sverka/pull/122))
- v1 Wave 2 — MCP & AI Integration ([#123](https://github.com/sverka-dev/sverka/pull/123))
- v1 Wave 2 — Sverka MCP server ([#124](https://github.com/sverka-dev/sverka/pull/124))
- v1 Wave 3 — RunSnapshot storage + suspend/resume types ([#126](https://github.com/sverka-dev/sverka/pull/126))
- v1 Wave 3 — Saga compensations (Spec 30, ADR-013) ([#127](https://github.com/sverka-dev/sverka/pull/127))
- v1 Wave 4 — Interoperability Engines ([#128](https://github.com/sverka-dev/sverka/pull/128))
- v1 Wave 5 — DX & Polish ([#129](https://github.com/sverka-dev/sverka/pull/129))
- @sverka/arena — generic benchmark framework with CRUD dashboard ([#150](https://github.com/sverka-dev/sverka/pull/150))
- @sverka/reporter — renderer core, text output, findings/policy gate (Phase 1) ([#151](https://github.com/sverka-dev/sverka/pull/151))
- @sverka/sarif-viewer-tui — standalone Ink TUI for SARIF files (Wave 1, PR1) ([#152](https://github.com/sverka-dev/sverka/pull/152))
- @sverka/sarif-viewer-web — standalone HTML report generator for SARIF (Wave 1, PR2) ([#153](https://github.com/sverka-dev/sverka/pull/153))
- SARIF pipeline — serializeSarif + --format sarif/web + sverka view ([#155](https://github.com/sverka-dev/sverka/pull/155))
- @sverka/ui — local web dashboard for SARIF findings + sverka ui command ([#156](https://github.com/sverka-dev/sverka/pull/156))
- @sverka/playground — browser sandbox for building and running check pipelines ([#158](https://github.com/sverka-dev/sverka/pull/158))
- run shell steps from project root + dogfood SARIF findings ([#167](https://github.com/sverka-dev/sverka/pull/167))
- warn on unknown config props in sverka validate/run ([#168](https://github.com/sverka-dev/sverka/pull/168))
- make repo installable as a Devin plugin ([#185](https://github.com/sverka-dev/sverka/pull/185))
- dogfood sverka pipeline + bun audit fixes ([#188](https://github.com/sverka-dev/sverka/pull/188))
- OIDC trusted publishing release pipeline ([#190](https://github.com/sverka-dev/sverka/pull/190))
- **cli:** add sverka compile command for github/gitlab targets ([#35](https://github.com/sverka-dev/sverka/pull/35))
- **deploy:** switch website deploy to GitHub Pages ([c5b10b6](https://github.com/sverka-dev/sverka/commit/c5b10b6))
- **nx:** onboard @nx-devkit plugins — typescript preset, skill tooling, release ([#187](https://github.com/sverka-dev/sverka/pull/187))
- **nx-cloud:** setup nx cloud workspace ([c61acaa](https://github.com/sverka-dev/sverka/commit/c61acaa))
- **nx-cloud:** setup nx cloud workspace ([#58](https://github.com/sverka-dev/sverka/pull/58))
- **website:** migrate to Starlight docs site with engdocs and specs ([3e5306f](https://github.com/sverka-dev/sverka/commit/3e5306f))

### 🩹 Fixes

- address CodeRabbit review threads ([b92ba98](https://github.com/sverka-dev/sverka/commit/b92ba98))
- address code review findings in packages/ ([76f1f83](https://github.com/sverka-dev/sverka/commit/76f1f83))
- add legacy eslint engine name to .codacy.yml disable_rules ([1fcb720](https://github.com/sverka-dev/sverka/commit/1fcb720))
- add .eslintrc.json to disable es-x rules for Codacy ESLint 8 ([0f7210f](https://github.com/sverka-dev/sverka/commit/0f7210f))
- use exclude_paths instead of invalid disable_rules in .codacy.yml ([0ac1b58](https://github.com/sverka-dev/sverka/commit/0ac1b58))
- runtime safety and condition handling in planner ([e14bb06](https://github.com/sverka-dev/sverka/commit/e14bb06))
- make outcomes required, add RuntimeFinalization type, widen OperandValue ([5a1305c](https://github.com/sverka-dev/sverka/commit/5a1305c))
- escape delimiters in matrix child IDs and reject duplicate values ([ff14e45](https://github.com/sverka-dev/sverka/commit/ff14e45))
- resolve SonarCloud and Codacy complexity findings ([a09ab0a](https://github.com/sverka-dev/sverka/commit/a09ab0a))
- Add ESLint 9 flat config + fix per-package lint scripts (sv-ei2) ([d0393a3](https://github.com/sverka-dev/sverka/commit/d0393a3))
- Core ID assignment — SHA-256 content-addressed IDs per ADR-006 ([b2570e4](https://github.com/sverka-dev/sverka/commit/b2570e4))
- address Codacy review threads and typecheck after merge ([3b8690a](https://github.com/sverka-dev/sverka/commit/3b8690a))
- address Qodo review findings and thread issues ([c233d24](https://github.com/sverka-dev/sverka/commit/c233d24))
- address CodeRabbit review threads (security, CI, planner, compilers) ([1a119c4](https://github.com/sverka-dev/sverka/commit/1a119c4))
- address Amazon Q and Codacy review findings on PR #28 ([#28](https://github.com/sverka-dev/sverka/issues/28))
- address CodeRabbit and Qodo iteration-2 findings on code files ([e0e41ff](https://github.com/sverka-dev/sverka/commit/e0e41ff))
- address CodeRabbit and Qodo doc review findings on PR #28 ([#28](https://github.com/sverka-dev/sverka/issues/28))
- scope wisp/nudge filter to bead ID prefix in watchdog ([7e165a2](https://github.com/sverka-dev/sverka/commit/7e165a2))
- configure Codacy and SonarCloud to exclude scripts/ utility directory ([48eca56](https://github.com/sverka-dev/sverka/commit/48eca56))
- address CodeRabbit iteration-3 findings on PR #28 ([#28](https://github.com/sverka-dev/sverka/issues/28))
- address Codacy post-merge findings on PR #28 ([#28](https://github.com/sverka-dev/sverka/issues/28))
- use urllib.parse for URI normalization, anchor Suspended grep ([48186b5](https://github.com/sverka-dev/sverka/commit/48186b5))
- literal grep for harness.mayor, handle file:/ URI scheme ([0995018](https://github.com/sverka-dev/sverka/commit/0995018))
- address qodo post-merge findings on PR #28 ([#28](https://github.com/sverka-dev/sverka/issues/28))
- rebrand from 'AI-first' to 'code-first TypeScript pipeline engine' ([eb477d7](https://github.com/sverka-dev/sverka/commit/eb477d7))
- remove stale Nx Cloud org, ignore .worktrees from project graph ([fdd46b6](https://github.com/sverka-dev/sverka/commit/fdd46b6))
- restore green typecheck baseline (81 pre-existing errors → 0) ([#116](https://github.com/sverka-dev/sverka/pull/116))
- MCP server typecheck errors (exactOptionalPropertyTypes + noUncheckedIndexedAccess) ([#125](https://github.com/sverka-dev/sverka/pull/125))
- bump Bun to 1.4.0 in CI and deploy-website workflows ([#140](https://github.com/sverka-dev/sverka/pull/140))
- audit fixes — stdout/stderr in JSON, findings pipeline, dead code removal ([#166](https://github.com/sverka-dev/sverka/pull/166))
- e2e verify graph/plan/compile — declare @sverka/workflow at root, lower exportStdout for CI targets ([#177](https://github.com/sverka-dev/sverka/pull/177))
- publish readiness — arena manifest, lockstep release ([#189](https://github.com/sverka-dev/sverka/pull/189))
- **04-decorators:** align decorators with spec, remove @output, add method-step support ([8dec135](https://github.com/sverka-dev/sverka/commit/8dec135))
- **cdk-split:** address coderabbitai review threads ([0ea77ff](https://github.com/sverka-dev/sverka/commit/0ea77ff))
- **checks:** sanitize output.path in extractFindings to prevent path traversal ([9c3bc7c](https://github.com/sverka-dev/sverka/commit/9c3bc7c))
- **checks:** wrap readFile in try/catch and skip only ENOENT ([cad0d00](https://github.com/sverka-dev/sverka/commit/cad0d00))
- **checks:** address v0-j-checks review threads ([27853b9](https://github.com/sverka-dev/sverka/commit/27853b9))
- **checks,sdk:** resolve Codacy findings on PR #25\n\n- extractFindings: use async readFile and extract path validation into\n resolveSafeOutputPath helper.\n- sverka.ts: pass context directly instead of conditional spread. ([#25](https://github.com/sverka-dev/sverka/issues/25))
- **checks,sdk:** resolve wave-11 review threads ([a75fe0e](https://github.com/sverka-dev/sverka/commit/a75fe0e))
- **ci:** contents: write for nx fix-ci auto-apply ([8b87c26](https://github.com/sverka-dev/sverka/commit/8b87c26))
- **ci:** pin all third-party actions to commit SHAs ([fbea33c](https://github.com/sverka-dev/sverka/commit/fbea33c))
- **ci:** resolve SonarCloud findings + add dependabot ([1fdcaaf](https://github.com/sverka-dev/sverka/commit/1fdcaaf))
- **cli:** propagate non-ENOENT unlink errors in baseline clear ([#12](https://github.com/sverka-dev/sverka/pull/12))
- **cli:** address PR review — path resolution, outcomes serialization, version extraction ([cf4998f](https://github.com/sverka-dev/sverka/commit/cf4998f))
- **cli:** address remaining review — TOCTOU init, test skip bug, type narrowing, function order ([300bc50](https://github.com/sverka-dev/sverka/commit/300bc50))
- **cli:** resolve absolute baseline paths and close TOCTOU in clear ([5dfb9c4](https://github.com/sverka-dev/sverka/commit/5dfb9c4))
- **cli:** add 5s timeout to isBinaryAvailable spawnSync ([c911d8f](https://github.com/sverka-dev/sverka/commit/c911d8f))
- **cli:** resolve Codacy complexity and line-count findings ([9faa9a1](https://github.com/sverka-dev/sverka/commit/9faa9a1))
- **cli:** add vitest aliases for runtime packages ([bca9a41](https://github.com/sverka-dev/sverka/commit/bca9a41))
- **cli:** init config conflict check, workspace-aware dependency, entry validation, package.json error handling ([dffa6fc](https://github.com/sverka-dev/sverka/commit/dffa6fc))
- **cli:** prefer named project export over default in loadConfig ([6c4f364](https://github.com/sverka-dev/sverka/commit/6c4f364))
- **cli:** avoid file-existence race in ensureConstructsDependency and isLocalWorkspace ([09a2e21](https://github.com/sverka-dev/sverka/commit/09a2e21))
- **cli:** self-contained config loading and init --detect fixes ([#179](https://github.com/sverka-dev/sverka/pull/179))
- **cli:** unify check/init --detect detection paths ([#180](https://github.com/sverka-dev/sverka/pull/180))
- **cli:** actionable error when a @sverka/* dist is missing ([#181](https://github.com/sverka-dev/sverka/pull/181))
- **cli, runtime, sdk:** resolve CodeRabbit review threads for wave-10-cli ([3fe5312](https://github.com/sverka-dev/sverka/commit/3fe5312))
- **cli,sdk:** preserve all sdk re-exports by disabling tsdown tree-shaking ([4d33da4](https://github.com/sverka-dev/sverka/commit/4d33da4))
- **cli,ui,sarif-viewer-tui:** e2e fixes for report/view surfaces ([#178](https://github.com/sverka-dev/sverka/pull/178))
- **codacy:** replace broken disable_rules with engine exclude_paths ([446def1](https://github.com/sverka-dev/sverka/commit/446def1))
- **compiler-github:** address PR #14 review — toKebab, idToken, setup-bun, execute cmd, interface order ([#14](https://github.com/sverka-dev/sverka/issues/14))
- **compiler-github:** resolve CodeRabbit review threads for wave-12 ([095dc11](https://github.com/sverka-dev/sverka/commit/095dc11))
- **compiler-gitlab:** address PR #16 review — default image, execute cmd, empty rules ([#16](https://github.com/sverka-dev/sverka/issues/16))
- **compiler-gitlab:** remove invalid regex flag in test ([407ebbb](https://github.com/sverka-dev/sverka/commit/407ebbb))
- **compiler-gitlab:** align contract/docs with implementation\n\n- Default image is oven/bun:latest; document Bun requirement.\n- Remove stale positional .sverka/plan.json from docs and JSDoc.\n- Add type exports usage in public-api test.\n- Use a Bun-capable image in custom-config test. ([28414d8](https://github.com/sverka-dev/sverka/commit/28414d8))
- **conformance:** address review threads for v0-m-conformance ([3ce3905](https://github.com/sverka-dev/sverka/commit/3ce3905))
- **conformance:** use pipelineV0 instead of compat pipeline from SDK ([07edbe5](https://github.com/sverka-dev/sverka/commit/07edbe5))
- **conformance:** address coderabbitai review threads ([e60fc3b](https://github.com/sverka-dev/sverka/commit/e60fc3b))
- **constructs,core:** address PR #38 review threads ([#38](https://github.com/sverka-dev/sverka/issues/38))
- **core:** remove JSON.stringify from canonical serialization and matrix/env encoding ([bc9349d](https://github.com/sverka-dev/sverka/commit/bc9349d))
- **core:** align canonicalStringify with tests (Date, undefined, lone surrogates) and update runtime-modes expectations ([fe92e6b](https://github.com/sverka-dev/sverka/commit/fe92e6b))
- **core:** remove dead code in validateOutputCollisions, throw on missing artifact path ([06ee98d](https://github.com/sverka-dev/sverka/commit/06ee98d))
- **core:** restore old API as compat layer for downstream packages ([9c54133](https://github.com/sverka-dev/sverka/commit/9c54133))
- **core:** condition dependency tests and docs lint; validate StepRef conditions ([87a9b1c](https://github.com/sverka-dev/sverka/commit/87a9b1c))
- **core:** correct pipeline output mapping in synthesize after rebase ([bff0a0b](https://github.com/sverka-dev/sverka/commit/bff0a0b))
- **core,ir:** align with main wave implementation to resolve SAST/review findings\n\nReplace the older core and ir source in the decouple branch with the\ncanonical versions from the main wave stack. This resolves SonarCloud/Codacy\ncomplexity and correctness findings and fixes the codeant/CodeRabbit\nthreads targeting the old core/ir code. ([de87a63](https://github.com/sverka-dev/sverka/commit/de87a63))
- **core,ir:** address CodeRabbit review findings ([a9b7190](https://github.com/sverka-dev/sverka/commit/a9b7190))
- **core,ir:** address CodeRabbit review findings ([000b6b8](https://github.com/sverka-dev/sverka/commit/000b6b8))
- **core,runtime-docker:** reduce Codacy complexity/line-count findings ([11e2bad](https://github.com/sverka-dev/sverka/commit/11e2bad))
- **decorators:** allow number/boolean interpolation in planning methods ([2cf7ca5](https://github.com/sverka-dev/sverka/commit/2cf7ca5))
- **decorators:** address SonarCloud reliability and code smell issues ([a5f4d80](https://github.com/sverka-dev/sverka/commit/a5f4d80))
- **discover:** resolve workspace globs to real dirs ([#176](https://github.com/sverka-dev/sverka/pull/176))
- **docs,agents,config:** address CodeRabbit review threads on PR #19 ([#19](https://github.com/sverka-dev/sverka/issues/19))
- **engdocs:** address review threads in v0 redesign foundation ([b4e2825](https://github.com/sverka-dev/sverka/commit/b4e2825))
- **engine-native:** address review threads for v0-f-engine ([38589a6](https://github.com/sverka-dev/sverka/commit/38589a6))
- **engine-native,runtimes:** address PR #41 review threads ([#41](https://github.com/sverka-dev/sverka/issues/41))
- **findings:** resolve SonarCloud quality gate findings ([7e4cafa](https://github.com/sverka-dev/sverka/commit/7e4cafa))
- **findings:** resolve Codacy quality gate findings ([d858065](https://github.com/sverka-dev/sverka/commit/d858065))
- **foundation:** address PR #37 review threads ([#37](https://github.com/sverka-dev/sverka/issues/37))
- **github:** reject unknown graph refs and preserve diagnostic messages ([686f1c7](https://github.com/sverka-dev/sverka/commit/686f1c7))
- **github:** address SonarCloud reliability and code smell issues ([097613f](https://github.com/sverka-dev/sverka/commit/097613f))
- **github:** revert replaceAll to replace with global flag for Codacy ([4e79723](https://github.com/sverka-dev/sverka/commit/4e79723))
- **gitlab:** address review threads for PR #49 ([#49](https://github.com/sverka-dev/sverka/issues/49))
- **gitlab:** per-entry rules, import reachability, reserved keys, public API ([96b7b9a](https://github.com/sverka-dev/sverka/commit/96b7b9a))
- **ir:** address SonarCloud + codeant-ai review findings ([b0956d5](https://github.com/sverka-dev/sverka/commit/b0956d5))
- **ir:** reduce cyclomatic complexity and mitigate ReDoS flag ([de941e4](https://github.com/sverka-dev/sverka/commit/de941e4))
- **ir:** replace regex validation with manual string parsing ([78ee1d7](https://github.com/sverka-dev/sverka/commit/78ee1d7))
- **ir:** reduce isValidMemoryString cyclomatic complexity below 10 ([79176da](https://github.com/sverka-dev/sverka/commit/79176da))
- **ir:** address CodeRabbit review threads for PR #2 ([#2](https://github.com/sverka-dev/sverka/issues/2))
- **ir:** reduce validateTopLevel cyclomatic complexity and pin typescript-eslint ([e84641b](https://github.com/sverka-dev/sverka/commit/e84641b))
- **ir:** address CodeRabbit review threads — ADR wording, markdown lint, validation order, ISO 8601 ([39e8ebe](https://github.com/sverka-dev/sverka/commit/39e8ebe))
- **ir:** complete dependsOn validation contract and align spec ([cf29c59](https://github.com/sverka-dev/sverka/commit/cf29c59))
- **ir:** allow empty sourceContextHash for SDK manual plans ([66aac7a](https://github.com/sverka-dev/sverka/commit/66aac7a))
- **ir:** add compat layer for old Plan API used by downstream packages ([5e5a7d1](https://github.com/sverka-dev/sverka/commit/5e5a7d1))
- **ir:** address SonarCloud reliability and code smell issues ([f676007](https://github.com/sverka-dev/sverka/commit/f676007))
- **ir:** fix ISO 8601 validation regression in compat/validate.ts ([a0ba76d](https://github.com/sverka-dev/sverka/commit/a0ba76d))
- **ir:** address coderabbitai review threads ([a4a24b5](https://github.com/sverka-dev/sverka/commit/a4a24b5))
- **ir,core:** address PR #39 review threads ([#39](https://github.com/sverka-dev/sverka/issues/39))
- **ir,runtime:** resolve all SonarCloud SAST findings ([c0e94a8](https://github.com/sverka-dev/sverka/commit/c0e94a8))
- **ir,runtime:** resolve Codacy complexity and line-count findings ([237731e](https://github.com/sverka-dev/sverka/commit/237731e))
- **lock:** restore @sverka/ir workspace dependency in bun.lock ([23be76f](https://github.com/sverka-dev/sverka/commit/23be76f))
- **merge-stack:** verify lower-branch content with trial 3-way merge ([f2a4a90](https://github.com/sverka-dev/sverka/commit/f2a4a90))
- **merge-stack:** fail closed on fetch, validate merge-tree OID, keep unverified PRs open ([c93871c](https://github.com/sverka-dev/sverka/commit/c93871c))
- **merge-stack,watchdog:** support SHA-256, source markers, grep -F ([62d9481](https://github.com/sverka-dev/sverka/commit/62d9481))
- **merge-stack,watchdog:** source-markers, case-insensitive bead regex, robust gc parsing, fetch once ([4cefcc1](https://github.com/sverka-dev/sverka/commit/4cefcc1))
- **planner:** resolve Codacy complexity and SonarCloud findings ([c9b52b4](https://github.com/sverka-dev/sverka/commit/c9b52b4))
- **planner:** resolve remaining SonarCloud test-assertion and PATH-hotspot findings ([4fc3874](https://github.com/sverka-dev/sverka/commit/4fc3874))
- **planner:** revalidate resolved review threads ([71fb3c0](https://github.com/sverka-dev/sverka/commit/71fb3c0))
- **planner:** address review threads for v0-g-planner ([d3ae989](https://github.com/sverka-dev/sverka/commit/d3ae989))
- **planner:** scope detection to root subtree for nested init --detect ([#182](https://github.com/sverka-dev/sverka/pull/182))
- **planner,core,ir:** address v0-g-planner review threads ([5b6a62e](https://github.com/sverka-dev/sverka/commit/5b6a62e))
- **plugin:** clone nested CapabilityDetail, define connector diagnostic behavior ([277bfea](https://github.com/sverka-dev/sverka/commit/277bfea))
- **plugin:** reject arrays as capability manifests, document operation.import ([08e00d3](https://github.com/sverka-dev/sverka/commit/08e00d3))
- **policy:** validate failOn rule shape before accessing severity ([f80e05f](https://github.com/sverka-dev/sverka/commit/f80e05f))
- **policy:** reduce createPolicy cyclomatic complexity for Codacy ([aae5437](https://github.com/sverka-dev/sverka/commit/aae5437))
- **policy,core,docs:** resolve open CodeRabbit threads on #10 ([#10](https://github.com/sverka-dev/sverka/issues/10))
- **pr-stack-resolve:** fix shell lint issues in stack resolve script ([eeb34b9](https://github.com/sverka-dev/sverka/commit/eeb34b9))
- **pr-stack-resolve:** fix shellcheck disable directive format ([72dd255](https://github.com/sverka-dev/sverka/commit/72dd255))
- **release:** repair actions/setup-node pin — sha didn't resolve ([dd04ce2](https://github.com/sverka-dev/sverka/commit/dd04ce2))
- **release:** drop --yes flag ([#191](https://github.com/sverka-dev/sverka/pull/191))
- **release:** commit in version step, tag in changelog step ([#192](https://github.com/sverka-dev/sverka/pull/192))
- **release:** pass version positionally to changelog ([#193](https://github.com/sverka-dev/sverka/pull/193))
- **review:** address Codacy/Qodo feedback on watchdog, runbook, and tests ([497fbf0](https://github.com/sverka-dev/sverka/commit/497fbf0))
- **review:** bind runbook head branch per PR and harden watchdog tests ([15aeef3](https://github.com/sverka-dev/sverka/commit/15aeef3))
- **review:** harden deploy workflow and pre-alpha banner accessibility ([ddb6c12](https://github.com/sverka-dev/sverka/commit/ddb6c12))
- **review:** disable Bun cache and align banner text ([5c8e31d](https://github.com/sverka-dev/sverka/commit/5c8e31d))
- **review:** base-path root handling and 404 home link ([b9f8b85](https://github.com/sverka-dev/sverka/commit/b9f8b85))
- **review:** scope deployment permissions to the deploy job ([37013d7](https://github.com/sverka-dev/sverka/commit/37013d7))
- **review:** split build/deploy jobs and simplify base normalization ([a13c727](https://github.com/sverka-dev/sverka/commit/a13c727))
- **runtime:** address 6 codeant-ai review threads ([720fb1e](https://github.com/sverka-dev/sverka/commit/720fb1e))
- **runtime:** restore old runtime packages as compat layer ([b3342e2](https://github.com/sverka-dev/sverka/commit/b3342e2))
- **runtime:** export both old and new APIs from runtime-host and runtime-docker ([b1bd02f](https://github.com/sverka-dev/sverka/commit/b1bd02f))
- **runtime-docker:** extract validateRequest/runContainer/finalizeResult to reduce complexity ([818a725](https://github.com/sverka-dev/sverka/commit/818a725))
- **runtime-docker:** address resolved review threads on socket policy, cache paths, and artifacts ([f2e5bc8](https://github.com/sverka-dev/sverka/commit/f2e5bc8))
- **runtime-docker, core, ir:** address CodeRabbit review threads for wave-5 ([474c118](https://github.com/sverka-dev/sverka/commit/474c118))
- **runtime-host:** extract validateRequest/finalizeResult to reduce complexity; pin devDeps ([5908184](https://github.com/sverka-dev/sverka/commit/5908184))
- **runtime-host:** treat spawn failure as runtime error ([c0e424f](https://github.com/sverka-dev/sverka/commit/c0e424f))
- **sarif:** normalize all URIs and reject boolean coordinates ([af686af](https://github.com/sverka-dev/sverka/commit/af686af))
- **sdk:** resolve Codacy complexity and line-count findings ([bbc8e14](https://github.com/sverka-dev/sverka/commit/bbc8e14))
- **sdk:** extract resolveDefaults to reduce buildPlanOperation complexity ([850e084](https://github.com/sverka-dev/sverka/commit/850e084))
- **sdk:** type buildPlanOperation return as PlanOperation for exactOptionalPropertyTypes ([4d31305](https://github.com/sverka-dev/sverka/commit/4d31305))
- **sdk:** address CodeRabbit review threads on PR #11 ([#11](https://github.com/sverka-dev/sverka/issues/11))
- **sdk:** revalidate resolved review threads ([bfbd3a4](https://github.com/sverka-dev/sverka/commit/bfbd3a4))
- **sdk:** reduce resolveDefaults cyclomatic complexity for Codacy ([ac9c258](https://github.com/sverka-dev/sverka/commit/ac9c258))
- **sdk:** forward PATH to host executor ([c47f227](https://github.com/sverka-dev/sverka/commit/c47f227))
- **sdk:** address review findings for v0-c-sdk ([cdbe6b8](https://github.com/sverka-dev/sverka/commit/cdbe6b8))
- **sdk:** address review findings for v0-c-sdk (source changes) ([c80f2cc](https://github.com/sverka-dev/sverka/commit/c80f2cc))
- **sdk:** remaining v0-c-sdk review threads ([d3f2a05](https://github.com/sverka-dev/sverka/commit/d3f2a05))
- **sdk:** add compat layer for old SDK API used by CLI ([a1426aa](https://github.com/sverka-dev/sverka/commit/a1426aa))
- **sdk:** add runtime-host and runtime-docker to sdk deps ([96ac85f](https://github.com/sverka-dev/sverka/commit/96ac85f))
- **sdk:** address coderabbitai review threads ([d303dd5](https://github.com/sverka-dev/sverka/commit/d303dd5))
- **sdk:** make runtime imports lazy for waves that replace @sverka/runtime ([31ff11a](https://github.com/sverka-dev/sverka/commit/31ff11a))
- **sdk:** make runtime imports lazy in root sverka.ts ([8e441f3](https://github.com/sverka-dev/sverka/commit/8e441f3))
- **sonar:** scope workflow permissions to jobs ([9dc60bd](https://github.com/sverka-dev/sverka/commit/9dc60bd))
- **watchdog:** match wisp/nudge exclusions to complete bead IDs ([e853eb1](https://github.com/sverka-dev/sverka/commit/e853eb1))
- **watchdog:** harden regex, use grep -m1, and add regression tests ([826399f](https://github.com/sverka-dev/sverka/commit/826399f))
- **wave-11-checks:** resolve Qodo review threads on SDK auto-discovery and check resolver ([9ee33e2](https://github.com/sverka-dev/sverka/commit/9ee33e2))
- **wave-9-sdk:** provide explicit localeCompare compare function for sourceContextHash changedFiles sort ([143e517](https://github.com/sverka-dev/sverka/commit/143e517))
- **website:** add @sverka/sdk to quick start install instructions ([4c50bb3](https://github.com/sverka-dev/sverka/commit/4c50bb3))
- **website:** address review feedback in sync-docs.ts ([672262f](https://github.com/sverka-dev/sverka/commit/672262f))
- **website:** use relative links in splash page so BASE_PATH is respected ([9572605](https://github.com/sverka-dev/sverka/commit/9572605))
- **website:** sync-docs refactor, per-page editUrl, runbooks, mermaid selector, deploy paths ([dc70ff8](https://github.com/sverka-dev/sverka/commit/dc70ff8))
- **website:** add sync-docs tests, warn on unresolved links, exclude tests from astro check ([b0e303a](https://github.com/sverka-dev/sverka/commit/b0e303a))
- **website:** publish only user-facing docs, drop engineering/specs pages ([c71781e](https://github.com/sverka-dev/sverka/commit/c71781e))
- **website:** remove dead singleFiles loop to satisfy SonarCloud reliability gate ([f9b9a59](https://github.com/sverka-dev/sverka/commit/f9b9a59))
- **website:** run sync before asserting engineering/specs are absent in tests ([844bccd](https://github.com/sverka-dev/sverka/commit/844bccd))
- **website:** consistent sidebar labels and deduplicate page titles ([7d5cee5](https://github.com/sverka-dev/sverka/commit/7d5cee5))
- **website:** address SonarCloud reliability findings ([ddbb2cf](https://github.com/sverka-dev/sverka/commit/ddbb2cf))
- **website:** address review threads for sidebar and frontmatter ([13a13a3](https://github.com/sverka-dev/sverka/commit/13a13a3))
- **website:** harden sidebar generation and add order assertions ([1d2a7b7](https://github.com/sverka-dev/sverka/commit/1d2a7b7))
- **website:** migrate Starlight sidebar to v0.39+ format, fix broken policy link ([#113](https://github.com/sverka-dev/sverka/pull/113))
- **website:** switch deploy runner to ubuntu-latest ([#114](https://github.com/sverka-dev/sverka/pull/114))
- **website:** remove concurrency group to unblock stuck deploy ([#115](https://github.com/sverka-dev/sverka/pull/115))

### 🔥 Performance

- **cli:** lazy-import reporter and MCP SDK to cut startup ~60% ([#183](https://github.com/sverka-dev/sverka/pull/183))

### ❤️ Thank You

- Devin @devin-ai-integration[bot]
- Devin AI @devin-ai-integration[bot]
- Petr Plenkov @ThePlenkov
- ThePlenkov @ThePlenkov
