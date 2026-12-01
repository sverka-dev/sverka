import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

type Finding = { code: string; file: string; message: string };

const root = join(process.cwd(), "specs", "key-n");
const keyId = /^[A-Z][A-Z0-9]{0,99}-[1-9][0-9]{0,18}$/u;
const requiredSections = ["Problem", "Design", "Verify"];
const findings: Finding[] = [];
const specs = new Map<string, { file: string; body: string }>();

function filesIn(directory: string): string[] {
  try {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) return filesIn(path);
      return entry.isFile() && entry.name.endsWith(".spec.md") ? [path] : [];
    });
  } catch {
    return [];
  }
}

function scalar(frontmatter: string, name: string): string | undefined {
  return frontmatter.match(new RegExp(`^${name}:\\s*(.+)$`, "mu"))?.[1]?.trim();
}

function list(frontmatter: string, name: string): string[] | undefined {
  const value = scalar(frontmatter, name);
  if (value === undefined || !value.startsWith("[") || !value.endsWith("]"))
    return undefined;
  return value
    .slice(1, -1)
    .split(",")
    .map((item) => item.trim().replace(/^['"]|['"]$/gu, ""))
    .filter(Boolean);
}

for (const file of filesIn(root)) {
  const relativeFile = relative(process.cwd(), file);
  const source = readFileSync(file, "utf8");
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/u);
  if (match === null) {
    findings.push({
      code: "invalid-frontmatter",
      file: relativeFile,
      message: "missing YAML frontmatter",
    });
    continue;
  }
  const [, frontmatter, body] = match;
  const id = scalar(frontmatter, "id");
  const status = scalar(frontmatter, "status");
  const area = scalar(frontmatter, "area");
  const title = scalar(frontmatter, "title");
  if (id === undefined || !keyId.test(id)) {
    findings.push({
      code: "invalid-id",
      file: relativeFile,
      message: "id must match KEY-N",
    });
    continue;
  }
  if (specs.has(id))
    findings.push({
      code: "duplicate-id",
      file: relativeFile,
      message: `${id} is declared more than once`,
    });
  specs.set(id, { file: relativeFile, body });
  if (scalar(frontmatter, "template") !== "brotocol/spec@2")
    findings.push({
      code: "invalid-template",
      file: relativeFile,
      message: "template must be brotocol/spec@2",
    });
  if (title === undefined || title.length === 0)
    findings.push({
      code: "missing-title",
      file: relativeFile,
      message: "title is required",
    });
  if (area === undefined || area.length === 0)
    findings.push({
      code: "missing-area",
      file: relativeFile,
      message: "area is required",
    });
  if (
    status === undefined ||
    !["draft", "active", "deprecated", "removed"].includes(status)
  )
    findings.push({
      code: "invalid-status",
      file: relativeFile,
      message: "status must be draft, active, deprecated, or removed",
    });
  for (const field of ["owns", "beads", "aliases"]) {
    if (list(frontmatter, field) === undefined)
      findings.push({
        code: "missing-list",
        file: relativeFile,
        message: `${field} must be an inline list`,
      });
  }
  for (const section of requiredSections) {
    if (!new RegExp(`^## ${section}\\s*$`, "mu").test(body))
      findings.push({
        code: "missing-section",
        file: relativeFile,
        message: `missing required section ${section}`,
      });
  }
}

for (const [id, spec] of specs) {
  const frontmatter =
    readFileSync(join(process.cwd(), spec.file), "utf8").match(
      /^---\r?\n([\s\S]*?)\r?\n---/u,
    )?.[1] ?? "";
  for (const field of ["parent", "superseded-by"]) {
    const target = scalar(frontmatter, field);
    if (target !== undefined && !specs.has(target))
      findings.push({
        code: "dangling-reference",
        file: spec.file,
        message: `${field} references unknown ${target}`,
      });
  }
  for (const reference of spec.body.matchAll(
    /\b([A-Z][A-Z0-9]{0,99}-[1-9][0-9]{0,18})\b/gu,
  )) {
    const target = reference[1];
    if (target !== id && !specs.has(target))
      findings.push({
        code: "dangling-reference",
        file: spec.file,
        message: `body references unknown ${target}`,
      });
  }
}

if (findings.length > 0) {
  for (const finding of findings.sort((a, b) =>
    `${a.file}:${a.code}`.localeCompare(`${b.file}:${b.code}`),
  )) {
    console.error(
      `spec lint ${finding.code}: ${finding.file}: ${finding.message}`,
    );
  }
  process.exit(1);
}
console.log(`spec lint: ${specs.size} KEY-N specs valid`);
