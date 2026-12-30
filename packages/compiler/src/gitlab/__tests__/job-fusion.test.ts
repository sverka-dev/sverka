import { describe, it, expect } from "vitest";
import {
  Project,
  Pipeline,
  ShellStep,
  PipelineCallStep,
  Entry,
  push,
  synthesize,
} from "@sverka/workflow";
import { compileGitlab } from "../../index.js";
import { parse } from "yaml";

function compileJobs(graph: ReturnType<typeof synthesize>) {
  const result = compileGitlab(graph);
  const doc = parse(result.artifacts[0]!.content) as Record<string, unknown>;
  const jobs: Record<string, { script: string[] }> = {};
  for (const [key, value] of Object.entries(doc)) {
    if (
      key !== "stages" &&
      key !== "workflow" &&
      key !== "variables" &&
      key !== "include" &&
      key !== "default" &&
      typeof value === "object" &&
      value !== null &&
      "script" in value
    ) {
      jobs[key] = value as { script: string[] };
    }
  }
  return { jobs };
}

describe("compileGitlab — job fusion (job group hint)", () => {
  it("compiles steps sharing a job hint into one job with concatenated scripts", () => {
    const proj = new Project("test");
    const p = new Pipeline(proj, "ci");
    new ShellStep(p, "build", { command: "bun run build", job: "verify" });
    new ShellStep(p, "lint", {
      command: "bun run lint",
      dependsOn: ["build"],
      job: "verify",
    });
    new Entry(p, "on-push", { trigger: push(), roots: ["lint"] });
    const yaml = compileJobs(synthesize(proj));
    expect(Object.keys(yaml.jobs)).toEqual(["verify"]);
    expect(yaml.jobs["verify"]!.script).toEqual([
      "bun run build",
      "bun run lint",
    ]);
  });

  it("orders fused members producers-before-consumers", () => {
    const proj = new Project("test");
    const p = new Pipeline(proj, "ci");
    new ShellStep(p, "lint", {
      command: "bun run lint",
      dependsOn: ["build"],
      job: "verify",
    });
    new ShellStep(p, "build", { command: "bun run build", job: "verify" });
    new Entry(p, "on-push", { trigger: push(), roots: ["lint"] });
    const yaml = compileJobs(synthesize(proj));
    expect(yaml.jobs["verify"]!.script).toEqual([
      "bun run build",
      "bun run lint",
    ]);
  });

  it("keeps ungrouped steps as separate jobs with correct stage ordering", () => {
    const proj = new Project("test");
    const p = new Pipeline(proj, "ci");
    new ShellStep(p, "build", { command: "bun run build" });
    new ShellStep(p, "lint", {
      command: "bun run lint",
      dependsOn: ["build"],
      job: "verify",
    });
    new Entry(p, "on-push", { trigger: push(), roots: ["lint"] });
    const yaml = compileJobs(synthesize(proj));
    expect(Object.keys(yaml.jobs).sort()).toEqual(["build", "verify"]);
    // The fused consumer keeps its dependency edge on the external job.
    const verify = (yaml.jobs as Record<string, { needs?: unknown }>)[
      "verify"
    ]!;
    expect(JSON.stringify(verify.needs)).toContain("build");
  });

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
    new Entry(p, "on-push", { trigger: push(), roots: ["deploy"] });
    expect(() => compileJobs(synthesize(proj))).toThrow(
      /disagree on 'environment'/,
    );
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
  it("emits an empty beforeScript when members declare setup, overriding pipeline defaults", () => {
    const proj = new Project("test");
    const p = new Pipeline(proj, "ci");
    new ShellStep(p, "build", {
      command: "bun run build",
      job: "verify",
      beforeScript: ["echo setup-a"],
    });
    new ShellStep(p, "lint", {
      command: "bun run lint",
      job: "verify",
      beforeScript: ["echo setup-b"],
    });
    new Entry(p, "on-push", {
      trigger: { kind: "push" },
      roots: ["build", "lint"],
    });
    const yaml = compileJobs(synthesize(proj));
    const job = yaml.jobs["verify"]! as Record<string, unknown>;
    expect(job["before_script"]).toEqual([]);
    expect(job["script"]).toContain("echo setup-a");
    expect(job["script"]).toContain("echo setup-b");
  });

  it("keeps the pipeline default hook when no member declares beforeScript", () => {
    const proj = new Project("test");
    const p = new Pipeline(proj, "ci");
    new ShellStep(p, "build", { command: "bun run build", job: "verify" });
    new ShellStep(p, "lint", { command: "bun run lint", job: "verify" });
    new Entry(p, "on-push", {
      trigger: { kind: "push" },
      roots: ["build", "lint"],
    });
    const yaml = compileJobs(synthesize(proj));
    expect(
      (yaml.jobs["verify"]! as Record<string, unknown>)["before_script"],
    ).toBeUndefined();
  });
  it("folds the pipeline default setup for members relying on it in mixed groups", () => {
    const proj = new Project("test");
    const p = new Pipeline(proj, "ci", {
      defaults: { beforeScript: ["npm ci"] },
    });
    new ShellStep(p, "build", {
      command: "npm run build",
      job: "verify",
      beforeScript: ["echo custom"],
    });
    new ShellStep(p, "test", {
      command: "npm test",
      dependsOn: ["build"],
      job: "verify",
    });
    new Entry(p, "on-push", {
      trigger: { kind: "push" },
      roots: ["test"],
    });
    const yaml = compileJobs(synthesize(proj));
    const job = yaml.jobs["verify"]! as Record<string, unknown>;
    const script = job["script"] as string[];
    // the custom-hook member keeps its own setup; the default-relying
    // member gets the default folded in right before its commands
    expect(script).toEqual([
      "echo custom",
      "npm run build",
      "npm ci",
      "npm test",
    ]);
    expect(job["before_script"]).toEqual([]);
  });

  it("folds the pipeline default per member when all members rely on it", () => {
    const proj = new Project("test");
    const p = new Pipeline(proj, "ci", {
      defaults: { beforeScript: ["npm ci"] },
    });
    new ShellStep(p, "build", { command: "npm run build", job: "verify" });
    new ShellStep(p, "test", {
      command: "npm test",
      dependsOn: ["build"],
      job: "verify",
    });
    new Entry(p, "on-push", {
      trigger: { kind: "push" },
      roots: ["test"],
    });
    const yaml = compileJobs(synthesize(proj));
    const job = yaml.jobs["verify"]! as Record<string, unknown>;
    // each member's unfused job would have run the default setup before
    // its own commands — the fused job preserves that per member
    expect(job["script"]).toEqual([
      "npm ci",
      "npm run build",
      "npm ci",
      "npm test",
    ]);
    expect(job["before_script"]).toEqual([]);
  });
  it("preserves explicit empty beforeScript overrides against the pipeline default", () => {
    const proj = new Project("test");
    const p = new Pipeline(proj, "ci", {
      defaults: { beforeScript: ["npm ci"] },
    });
    new ShellStep(p, "build", {
      command: "npm run build",
      job: "verify",
      beforeScript: [],
    });
    new ShellStep(p, "test", {
      command: "npm test",
      dependsOn: ["build"],
      job: "verify",
      beforeScript: [],
    });
    new Entry(p, "on-push", {
      trigger: { kind: "push" },
      roots: ["test"],
    });
    const yaml = compileJobs(synthesize(proj));
    const job = yaml.jobs["verify"]! as Record<string, unknown>;
    // members explicitly disabled setup — the fused job must keep the
    // empty override or the default would run commands they rejected
    expect(job["before_script"]).toEqual([]);
    expect(job["script"]).toEqual(["npm run build", "npm test"]);
  });
  it("handles deep dependency chains without stack overflow", () => {
    const proj = new Project("test");
    const p = new Pipeline(proj, "ci");
    const depth = 1500;
    new ShellStep(p, "step-0", { command: "echo 0", job: "verify" });
    for (let i = 1; i < depth; i++) {
      new ShellStep(p, `step-${i}`, {
        command: `echo ${i}`,
        dependsOn: [`step-${i - 1}`],
        job: "verify",
      });
    }
    new Entry(p, "on-push", {
      trigger: { kind: "push" },
      roots: [`step-${depth - 1}`],
    });
    const yaml = compileJobs(synthesize(proj));
    expect(yaml.jobs["verify"]!.script).toHaveLength(depth);
  });
  it("fuses callee-internal groups per call path after expansion", () => {
    const proj = new Project("test");
    const deploy = new Pipeline(proj, "deploy");
    new ShellStep(deploy, "apply", { command: "apply", job: "verify" });
    new ShellStep(deploy, "check", {
      command: "check",
      dependsOn: ["apply"],
      job: "verify",
    });
    const ci = new Pipeline(proj, "ci");
    new PipelineCallStep(ci, "deploy-staging", { callee: "deploy" });
    new Entry(ci, "on-push", {
      trigger: { kind: "push" },
      roots: ["deploy-staging"],
    });
    const yaml = compileJobs(synthesize(proj));
    // callee members fuse into one namespaced job — no divergent-entry
    // rejection, no fusion across the call boundary
    const job = yaml.jobs["ci-deploy-staging-verify"] as
      Record<string, unknown> | undefined;
    expect(job).toBeDefined();
    expect(job!["script"]).toEqual(["apply", "check"]);
  });
  it("rejects group hints containing a slash", () => {
    const proj = new Project("test");
    const p = new Pipeline(proj, "ci");
    new ShellStep(p, "build", {
      command: "bun run build",
      job: "ci/deploy-staging/verify",
    });
    new ShellStep(p, "lint", {
      command: "bun run lint",
      job: "ci/deploy-staging/verify",
    });
    new Entry(p, "on-push", {
      trigger: { kind: "push" },
      roots: ["build", "lint"],
    });
    expect(() => compileJobs(synthesize(proj))).toThrow(/reserved/);
  });
});
