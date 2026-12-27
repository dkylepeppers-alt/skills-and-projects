#!/usr/bin/env node
// Builds the Strip Poker package from src/ with Marinara-Agents' own build script, the way packages/poker is built.
//
//   node build.mjs --engine <Marinara-Engine checkout> --agents <Marinara-Agents checkout>
//   node build.mjs --engine … --agents … --release     also writes releases/v<version>/, which must not exist yet
//
// Both checkouts need their dependencies (README.md, "Rebuild"). Neither is changed: the build runs in a copy of the
// Agents checkout under build/, where this package is added to the list of features. Output: build/package/.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const ROOT = dirname(fileURLToPath(import.meta.url));
const PACKAGE = JSON.parse(readFileSync(join(ROOT, "src/feature.json"), "utf8"));
const { id, version } = PACKAGE;

const { values } = parseArgs({
  options: { engine: { type: "string" }, agents: { type: "string" }, release: { type: "boolean", default: false } },
});
if (!values.engine || !values.agents) {
  console.error("Usage: node build.mjs --engine <Marinara-Engine> --agents <Marinara-Agents> [--release]");
  process.exit(1);
}
const engine = resolve(values.engine);
const agents = resolve(values.agents);
const release = join(ROOT, "releases", `v${version}`);
if (values.release && existsSync(release)) {
  console.error(`${release} exists. Releases are kept as they were: raise the version in src/feature.json first.`);
  process.exit(1);
}

const git = (cwd, ...args) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim();
const contract = readFileSync(join(engine, "packages/shared/src/schemas/capability-package.schema.ts"), "utf8");
const [, major, minor] = /supportedCapabilityApi = Object\.freeze\(\{ major: (\d+), minor: (\d+)/.exec(contract) ?? [];
if (!major) throw new Error("The Engine checkout does not say which Capability API it has.");
const builtAgainst = {
  engineVersion: JSON.parse(readFileSync(join(engine, "package.json"), "utf8")).version,
  engineCommit: git(engine, "rev-parse", "HEAD"),
};

// A copy of what the Agents build reads. Its artifacts/ and dependencies stay where they are.
const work = join(ROOT, "build", "agents");
rmSync(work, { recursive: true, force: true });
mkdirSync(join(work, "artifacts"), { recursive: true });
for (const path of new Set(git(agents, "ls-files").split("\n").map((file) => file.split("/")[0]))) {
  if (path !== "artifacts" && path !== "tests") cpSync(join(agents, path), join(work, path), { recursive: true });
}
symlinkSync(join(agents, "node_modules"), join(work, "node_modules"), "junction");

const sourceRoot = join(work, "packages", id, "src/engine");
cpSync(join(ROOT, "src/engine"), sourceRoot, { recursive: true });
const feature = {
  ...PACKAGE,
  capabilityApi: { major: Number(major), minor: Number(minor) },
  builtAgainst,
  packageSourceRoot: sourceRoot,
};
const script = join(work, "scripts/build-feature-packages.mjs");
let text = readFileSync(script, "utf8");
for (const [from, to] of [
  [/^const features = \[$/m, `const features = [\n  ${JSON.stringify(feature)},`],
  [/author: "Pasta Devs"/, `author: ${JSON.stringify(PACKAGE.author)}`],
  // The catalog and the store listing are the Agents repository's own.
  [/^await writeCatalogFamily\(repoRoot, catalog\);$/m, ""],
]) {
  if (!from.test(text)) throw new Error(`The Agents build script has changed: ${from} matches nothing in it.`);
  text = text.replace(from, () => to);
}
writeFileSync(script, text);
execFileSync(process.execPath, [script, id], {
  cwd: work,
  stdio: "inherit",
  env: { ...process.env, MARINARA_ENGINE_ROOT: engine },
});

const built = join(work, "packages", id);
const manifest = JSON.parse(readFileSync(join(built, "manifest.json"), "utf8"));
const sha256 = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
const out = join(ROOT, "build/package");
rmSync(out, { recursive: true, force: true });
for (const file of ["manifest.json", ...manifest.files.map((entry) => entry.path)]) {
  cpSync(join(built, file), join(out, file));
}
for (const entry of manifest.files) {
  if (sha256(join(out, entry.path)) !== entry.sha256) throw new Error(`${entry.path} is not the file in the manifest.`);
}
console.log(`Built ${id} ${version} for Engine ${builtAgainst.engineVersion} (${builtAgainst.engineCommit.slice(0, 10)})`);

if (values.release) {
  cpSync(out, join(release, "package"), { recursive: true });
  cpSync(join(ROOT, "install.mjs"), join(release, "install.mjs"));
  const files = ["install.mjs", ...readdirSync(join(release, "package"), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(release.length + 1).replaceAll("\\", "/"))].sort();
  writeFileSync(join(release, "SHA256SUMS"), files.map((file) => `${sha256(join(release, file))}  ${file}\n`).join(""));
  console.log(`Wrote ${release}`);
}
