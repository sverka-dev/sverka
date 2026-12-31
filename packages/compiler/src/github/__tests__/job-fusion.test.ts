import { describe, it, expect } from "vitest";
import { parse } from "yaml";
import {
  Project,
  Pipeline,
  ShellStep,
  PipelineCallStep,
  Entry,
  synthesize,
} from "@sverka/workflow";
import { compileGithub } from "../../index.js";

interface YamlJob {
  needs?: string | string[];
  steps: {
    name?: string;
    uses?: string;
    run?: string;
    with?: Record<string, unknown>;
  }[];
}

function compileJobs(graph: ReturnType<typeof synthesize>) {
  const result = compileGithub(graph, {
    setup: [
      { name: "Setup Bun", uses: "oven-sh/setup-bun@v2" },
      { name: "Install dependencies", run: "bun install" },
    ],
  });
  return parse(result.artifacts[0]!.content) as {
    jobs: Record<string, YamlJob>;
  };
}

describe("compileGithub — job fusion (job group hint)", () => {
  it("compiles steps sharing a job hint into one job", () => {
    const proj = new Project("test");
    const p = new Pipeline(proj, "ci");
    new ShellStep(p, "build", { command: "bun run build", job: "verify" });
    new ShellStep(p, "lint", {
      command: "bun run lint",
      dependsOn: ["build"],
      job: "verify",
    });
    new ShellStep(p, "test", {
      command: "bun run test",
      dependsOn: ["build"],
      job: "verify",
    });
    new Entry(p, "on-push", {
      trigger: { kind: "push" },
      roots: ["lint", "test"],
    });
    const yaml = compileJobs(synthesize(proj));
    expect(Object.keys(yaml.jobs)).toEqual(["verify"]);
  });

  it("dedupes the bootstrap prefix inside the fused job", () => {
    const proj = new Project("test");
    const p = new Pipeline(proj, "ci");
    new ShellStep(p, "build", { command: "bun run build", job: "verify" });
    new ShellStep(p, "lint", {
      command: "bun run lint",
      dependsOn: ["build"],
      job: "verify",
    });
    new Entry(p, "on-push", { trigger: { kind: "push" }, roots: ["lint"] });
    const yaml = compileJobs(synthesize(proj));
    const steps = yaml.jobs["verify"]!.steps;
    const checkouts = steps.filter(
      (s) => s.uses === "actions/checkout@v7",
    ).length;
    const installs = steps.filter(
      (s) => s.name === "Install dependencies",
    ).length;
    expect(checkouts).toBe(1);
    expect(installs).toBe(1);
    const runs = steps
      .filter((s) => s.run && s.run !== "bun install")
      .map((s) => s.run);
    expect(runs).toEqual(["bun run build", "bun run lint"]);
  });

  it("orders fused members producers-before-consumers", () => {
    const proj = new Project("test");
    const p = new Pipeline(proj, "ci");
    // Declare consumer first — fusion must still run the producer first.
    new ShellStep(p, "lint", {
      command: "bun run lint",
      dependsOn: ["build"],
      job: "verify",
    });
    new ShellStep(p, "build", { command: "bun run build", job: "verify" });
    new Entry(p, "on-push", { trigger: { kind: "push" }, roots: ["lint"] });
    const yaml = compileJobs(synthesize(proj));
    const runs = yaml.jobs["verify"]!.steps.filter(
      (s) => s.run && s.run !== "bun install",
    ).map((s) => s.run);
    expect(runs).toEqual(["bun run build", "bun run lint"]);
  });

  it("keeps ungrouped steps as separate jobs and wires needs across the boundary", () => {
    const proj = new Project("test");
    const p = new Pipeline(proj, "ci");
    new ShellStep(p, "build", { command: "bun run build" });
    new ShellStep(p, "lint", {
      command: "bun run lint",
      dependsOn: ["build"],
      job: "verify",
    });
    new ShellStep(p, "test", {
      command: "bun run test",
      dependsOn: ["build"],
      job: "verify",
    });
    new Entry(p, "on-push", {
      trigger: { kind: "push" },
      roots: ["lint", "test"],
    });
    const yaml = compileJobs(synthesize(proj));
    expect(Object.keys(yaml.jobs).sort()).toEqual(["build", "verify"]);
    expect(yaml.jobs["verify"]!.needs).toEqual("build");
  });

  it("drops artifact downloads satisfied inside the fused job", () => {
    const proj = new Project("test");
    const p = new Pipeline(proj, "ci");
    new ShellStep(p, "pack", {
      command: "npm pack",
      outputs: { "pack.tgz": { type: "artifact", path: "pack.tgz" } },
      job: "verify",
    });
    new ShellStep(p, "consume", {
      command: "tar tzf pack.tgz",
      dependsOn: ["pack"],
      inputs: [
        { kind: "step", step: "pack", output: "pack.tgz", type: "artifact" },
      ],
      job: "verify",
    });
    new Entry(p, "on-push", { trigger: { kind: "push" }, roots: ["consume"] });
    const yaml = compileJobs(synthesize(proj));
    const steps = yaml.jobs["verify"]!.steps;
    expect(
      steps.some((s) => s.uses?.startsWith("actions/download-artifact@")),
    ).toBe(false);
    // Upload is kept — external consumers may still need the artifact.
    expect(
      steps.some((s) => s.uses?.startsWith("actions/upload-artifact@")),
    ).toBe(true);
  });

  it("rejects value dependencies inside a group", () => {
    const proj = new Project("test");
    const p = new Pipeline(proj, "ci");
    new ShellStep(p, "producer", {
      command: "echo hi",
      outputs: { x: { type: "string" } },
      job: "verify",
    });
    new ShellStep(p, "consumer", {
      command: "echo ${x}",
      dependsOn: ["producer"],
      inputs: [{ kind: "step", step: "producer", output: "x", type: "string" }],
      job: "verify",
    });
    new Entry(p, "on-push", { trigger: { kind: "push" }, roots: ["consumer"] });
    expect(() => compileJobs(synthesize(proj))).toThrow(/cannot share a job/);
  });

  it("rejects matrix steps inside a group", () => {
    const proj = new Project("test");
    const p = new Pipeline(proj, "ci");
    new ShellStep(p, "build", { command: "bun run build", job: "verify" });
    new ShellStep(p, "test", {
      command: "bun run test",
      dependsOn: ["build"],
      job: "verify",
      matrix: {
        dimensions: { os: ["ubuntu-latest", "macos-latest"] },
      } as never,
    });
    new Entry(p, "on-push", { trigger: { kind: "push" }, roots: ["test"] });
    expect(() => compileJobs(synthesize(proj))).toThrow(
      /cannot share a job|matrix/,
    );
  });
});

describe("compileGithub — job fusion safety", () => {
  it("rejects groups whose members carry different environments", () => {
    const proj = new Project("test");
    const p = new Pipeline(proj, "ci");
    new ShellStep(p, "check", { command: "echo ok", job: "verify" });
    new ShellStep(p, "deploy", {
      command: "echo deploy",
      dependsOn: ["check"],
      job: "verify",
      environment: { name: "production" } as never,
    });
    new Entry(p, "on-push", { trigger: { kind: "push" }, roots: ["deploy"] });
    expect(() => compileJobs(synthesize(proj))).toThrow(
      /disagree on 'environment'/,
    );
  });

  it("accepts critical props differing only in key order", () => {
    // regression: critical-prop comparison must be key-order-insensitive
    // — authored objects with reordered keys are not semantic divergence
    const proj = new Project("test");
    const p = new Pipeline(proj, "ci");
    new ShellStep(p, "check", {
      command: "echo ok",
      job: "verify",
      concurrency: { group: "deploy", cancelInProgress: true } as never,
    });
    new ShellStep(p, "deploy", {
      command: "echo deploy",
      dependsOn: ["check"],
      job: "verify",
      concurrency: { cancelInProgress: true, group: "deploy" } as never,
    });
    new Entry(p, "on-push", { trigger: { kind: "push" }, roots: ["deploy"] });
    const yaml = compileJobs(synthesize(proj));
    expect(yaml.jobs["verify"]).toBeDefined();
  });

  it("rejects critical props with a nested value mismatch", () => {
    const proj = new Project("test");
    const p = new Pipeline(proj, "ci");
    new ShellStep(p, "check", {
      command: "echo ok",
      job: "verify",
      concurrency: { group: "deploy", cancelInProgress: true } as never,
    });
    new ShellStep(p, "deploy", {
      command: "echo deploy",
      dependsOn: ["check"],
      job: "verify",
      concurrency: { group: "deploy", cancelInProgress: false } as never,
    });
    new Entry(p, "on-push", { trigger: { kind: "push" }, roots: ["deploy"] });
    expect(() => compileJobs(synthesize(proj))).toThrow(
      /disagree on 'concurrency'/,
    );
  });

  it("rejects pipeline-call steps inside a group", () => {
    const proj = new Project("test");
    const p = new Pipeline(proj, "ci");
    const callee = new Pipeline(proj, "callee");
    new ShellStep(callee, "inner", { command: "echo hi" });
    new ShellStep(p, "build", { command: "bun run build", job: "verify" });
    new PipelineCallStep(p, "invoke", {
      callee: callee.node.id,
      job: "verify",
    });
    new Entry(p, "on-push", {
      trigger: { kind: "push" },
      roots: ["build", "invoke"],
    });
    expect(() => compileJobs(synthesize(proj))).toThrow(/pipeline call/);
  });

  it("rejects groups whose members are reached by different entries", () => {
    const proj = new Project("test");
    const p = new Pipeline(proj, "ci");
    new ShellStep(p, "build", { command: "bun run build", job: "verify" });
    new ShellStep(p, "lint", { command: "bun run lint", job: "verify" });
    new Entry(p, "on-push", {
      trigger: { kind: "push" },
      roots: ["build"],
    });
    new Entry(p, "on-pr", {
      trigger: { kind: "changeRequest" },
      roots: ["build", "lint"],
    });
    expect(() => compileJobs(synthesize(proj))).toThrow(
      /reached by different entries/,
    );
  });

  it("sanitizes freeform group hints into valid job ids", () => {
    const proj = new Project("test");
    const p = new Pipeline(proj, "ci");
    new ShellStep(p, "build", { command: "bun run build", job: "my group!" });
    new ShellStep(p, "lint", { command: "bun run lint", job: "my group!" });
    new Entry(p, "on-push", {
      trigger: { kind: "push" },
      roots: ["lint"],
    });
    const yaml = compileJobs(synthesize(proj));
    expect(Object.keys(yaml.jobs)).toEqual(["my-group-"]);
  });

  it("keeps identical authored commands in every member", () => {
    const proj = new Project("test");
    const p = new Pipeline(proj, "ci");
    new ShellStep(p, "lint", { command: "bun run lint", job: "verify" });
    new ShellStep(p, "lint2", {
      command: "bun run lint",
      dependsOn: ["lint"],
      job: "verify",
    });
    new Entry(p, "on-push", {
      trigger: { kind: "push" },
      roots: ["lint2"],
    });
    const yaml = compileJobs(synthesize(proj));
    const runs = yaml.jobs["verify"]!.steps.filter(
      (s) => s.run === "bun run lint",
    ).length;
    expect(runs).toBe(2);
  });

  it("rejects groups that would create circular needs", () => {
    const proj = new Project("test");
    const p = new Pipeline(proj, "ci");
    new ShellStep(p, "a", { command: "echo a", job: "verify" });
    new ShellStep(p, "b", { command: "echo b", dependsOn: ["a"] });
    new ShellStep(p, "c", {
      command: "echo c",
      dependsOn: ["b"],
      job: "verify",
    });
    new Entry(p, "on-push", {
      trigger: { kind: "push" },
      roots: ["c"],
    });
    expect(() => compileJobs(synthesize(proj))).toThrow(/circular needs/);
  });
  it("rejects groups whose members diverge on cache", () => {
    const proj = new Project("test");
    const p = new Pipeline(proj, "ci");
    new ShellStep(p, "build", {
      command: "bun run build",
      job: "verify",
      cache: { paths: ["node_modules"], key: "node-1", policy: "pull-push" },
    });
    new ShellStep(p, "lint", { command: "bun run lint", job: "verify" });
    new Entry(p, "on-push", {
      trigger: { kind: "push" },
      roots: ["build", "lint"],
    });
    expect(() => compileJobs(synthesize(proj))).toThrow(/diverge on cache/);
  });

  it("accepts groups whose members share an identical cache spec", () => {
    const proj = new Project("test");
    const p = new Pipeline(proj, "ci");
    // separate literals in different key order — an order-sensitive
    // comparison must not reject them
    new ShellStep(p, "build", {
      command: "bun run build",
      job: "verify",
      cache: { paths: ["node_modules"], key: "node-1", policy: "pull-push" },
    });
    new ShellStep(p, "lint", {
      command: "bun run lint",
      dependsOn: ["build"],
      job: "verify",
      cache: { policy: "pull-push", key: "node-1", paths: ["node_modules"] },
    });
    new Entry(p, "on-push", {
      trigger: { kind: "push" },
      roots: ["lint"],
    });
    const yaml = compileJobs(synthesize(proj));
    const steps = yaml.jobs["verify"]!.steps as {
      uses?: string;
      run?: string;
    }[];
    // exactly one cache action — the strip must account for the cache
    // slot in the bootstrap prefix, or later members keep a duplicate
    const cacheSteps = steps.filter(
      (s) => typeof s.uses === "string" && s.uses.startsWith("actions/cache"),
    );
    expect(cacheSteps).toHaveLength(1);
    // each member command exactly once, setup and checkout not duplicated
    expect(steps.filter((s) => s.run === "bun run build")).toHaveLength(1);
    expect(steps.filter((s) => s.run === "bun run lint")).toHaveLength(1);
    expect(steps.filter((s) => s.run === "bun install")).toHaveLength(1);
    const checkouts = steps.filter(
      (s) =>
        typeof s.uses === "string" && s.uses.startsWith("actions/checkout"),
    );
    expect(checkouts).toHaveLength(1);
  });
  it("does not over-strip when config.setup itself contains a cache action", () => {
    // regression: scanning the lowered prefix for cache actions counts
    // setup-authored ones that bootstrapPrefixLen already includes,
    // over-extending the strip bound and silently dropping member commands
    const proj = new Project("test");
    const p = new Pipeline(proj, "ci");
    // identical member commands: differing commands stop the strip at
    // the first mismatch even when the bound is wrong, so only identical
    // commands prove no over-strip — both copies must survive
    new ShellStep(p, "build", {
      command: "bun run verify",
      job: "verify",
      cache: { paths: ["node_modules"], key: "node-1" },
    });
    new ShellStep(p, "lint", {
      command: "bun run verify",
      dependsOn: ["build"],
      job: "verify",
      cache: { paths: ["node_modules"], key: "node-1" },
    });
    new Entry(p, "on-push", {
      trigger: { kind: "push" },
      roots: ["lint"],
    });
    const result = compileGithub(synthesize(proj), {
      setup: [
        { name: "Cache toolchain", uses: "actions/cache@v4" },
        { name: "Install dependencies", run: "bun install" },
      ],
    });
    const yaml = parse(result.artifacts[0]!.content) as {
      jobs: Record<string, YamlJob>;
    };
    const steps = yaml.jobs["verify"]!.steps as { run?: string }[];
    expect(steps.filter((s) => s.run === "bun run verify")).toHaveLength(2);
    // the setup cache action and install survive exactly once each
    expect(steps.filter((s) => s.run === "bun install")).toHaveLength(1);
  });

  it("accepts cache specs that differ only in omitted defaults", () => {
    const proj = new Project("test");
    const p = new Pipeline(proj, "ci");
    new ShellStep(p, "build", {
      command: "bun run build",
      job: "verify",
      cache: { paths: ["node_modules"], key: "node-1" },
    });
    new ShellStep(p, "lint", {
      command: "bun run lint",
      dependsOn: ["build"],
      job: "verify",
      cache: {
        paths: ["node_modules"],
        key: "node-1",
        policy: "pull-push",
        restoreKeys: [],
      },
    });
    new Entry(p, "on-push", {
      trigger: { kind: "push" },
      roots: ["lint"],
    });
    // omitted policy ≡ explicit pull-push, empty restoreKeys ≡ omitted —
    // both lower to the identical cache step, so the group must fuse
    const yaml = compileJobs(synthesize(proj));
    expect(yaml.jobs["verify"]).toBeDefined();
  });
});
