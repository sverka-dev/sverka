import { describe, expect, it } from "vitest";
import { Project, ShellStep, synthesize } from "@sverka/workflow";
import type { Pipeline } from "@sverka/workflow";
import { nodePipeline } from "../index.js";

function shellSteps(ci: Pipeline): ReadonlyMap<string, ShellStep> {
  const steps = new Map<string, ShellStep>();
  for (const child of ci.node.children) {
    if (child instanceof ShellStep) steps.set(child.node.id, child);
  }
  return steps;
}

function ids(ci: Pipeline): string[] {
  return ci.node.children.map((c) => c.node.id);
}

describe("nodePipeline — Spec 58 test plan", () => {
  it("1. zero options produces the canonical chain, synthesizes clean", () => {
    const proj = new Project("verify");
    const ci = nodePipeline(proj);
    expect(ids(ci)).toEqual(["build", "typecheck", "lint", "test"]);
    const steps = shellSteps(ci);
    expect(steps.get("typecheck")?.dependsOn).toEqual(["build"]);
    expect(steps.get("lint")?.dependsOn).toEqual(["typecheck"]);
    expect(steps.get("test")?.dependsOn).toEqual(["lint"]);
    expect(() => synthesize(proj)).not.toThrow();
  });

  it("2. checks subset constructs exactly those steps, edges re-link through the subset", () => {
    const proj = new Project("verify");
    const ci = nodePipeline(proj, { checks: ["build", "test"] });
    expect(ids(ci)).toEqual(["build", "test"]);
    expect(shellSteps(ci).get("test")?.dependsOn).toEqual(["build"]);
    expect(() => synthesize(proj)).not.toThrow();
  });

  it("3. stepProps tweak lands on the step, untouched props keep defaults", () => {
    const proj = new Project("verify");
    const ci = nodePipeline(proj, {
      pm: "bun",
      stepProps: { lint: { command: "bun run lint:strict" } },
    });
    const steps = shellSteps(ci);
    expect(steps.get("lint")?.command).toBe("bun run lint:strict");
    expect(steps.get("build")?.command).toBe("bun run build");
  });

  it("3b. stepProps dependsOn replaces the canonical edge wholesale", () => {
    const proj = new Project("verify");
    const ci = nodePipeline(proj, {
      stepProps: { test: { dependsOn: ["lint", "build"] } },
    });
    expect(shellSteps(ci).get("test")?.dependsOn).toEqual(["lint", "build"]);
  });

  it("4. addition interop — consumer step references preset ids, synthesizes clean", () => {
    const proj = new Project("verify");
    const ci = nodePipeline(proj);
    new ShellStep(ci, "e2e", {
      command: "npm run test:e2e",
      dependsOn: ["build"],
    });
    expect(ids(ci)).toContain("e2e");
    expect(() => synthesize(proj)).not.toThrow();
  });

  it("5. pm selection changes emitted commands", () => {
    const npmCi = nodePipeline(new Project("verify"), { pm: "npm" });
    const bunCi = nodePipeline(new Project("verify"), { pm: "bun" });
    expect(shellSteps(npmCi).get("build")?.command).toBe("npm run build");
    expect(shellSteps(bunCi).get("build")?.command).toBe("bun run build");
  });

  it("5b. pm defaults to npm", () => {
    const ci = nodePipeline(new Project("verify"));
    expect(shellSteps(ci).get("build")?.command).toBe("npm run build");
  });

  it("6. documented ids are pinned — renaming is a detected breaking change", () => {
    const ci = nodePipeline(new Project("verify"));
    expect(ci.node.id).toBe("ci");
    expect(ids(ci)).toEqual(["build", "typecheck", "lint", "test"]);
  });

  it("7. unknown checks and stepProps keys fail loud — a typo never silently drops a check", () => {
    expect(() =>
      nodePipeline(new Project("verify"), {
        checks: ["build", "tests" as never],
      }),
    ).toThrow(/unknown check 'tests'/);
    expect(() =>
      nodePipeline(new Project("verify"), {
        stepProps: { testing: { command: "x" } } as never,
      }),
    ).toThrow(/unknown stepProps key 'testing'/);
  });
});
