#!/usr/bin/env node
// Installs Strip Poker into a Marinara Engine data folder, or takes it out again. Run it with the Engine stopped.
//
//   node install.mjs --data-dir <Marinara-Engine>/packages/server/data
//   node install.mjs --data-dir <…> --uninstall
//
// It copies the package to <data>/capability-packages/versions/strip-poker/<version>/ and lists it in
// <data>/capability-packages/installed.json, after a backup of that file. It changes nothing else there.
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const ID = "strip-poker";
const HERE = dirname(fileURLToPath(import.meta.url));
const USAGE = "Usage: node install.mjs --data-dir <Marinara-Engine>/packages/server/data [--uninstall] [--port 7860]";

/** The files beside this script (a release), or the newest release under it (the project folder). */
function packageFolder() {
  if (existsSync(join(HERE, "package/manifest.json"))) return join(HERE, "package");
  const numbers = (name) => name.slice(1).split(".").map(Number);
  const releases = existsSync(join(HERE, "releases")) ? readdirSync(join(HERE, "releases")) : [];
  const [newest] = releases
    .filter((name) => /^v\d+\.\d+\.\d+$/.test(name) && existsSync(join(HERE, "releases", name, "package/manifest.json")))
    .sort((a, b) => {
      const [left, right] = [numbers(a), numbers(b)];
      return right[0] - left[0] || right[1] - left[1] || right[2] - left[2];
    });
  if (!newest) throw new Error("There is no built package beside this script.");
  return join(HERE, "releases", newest, "package");
}

/** The manifest, once every file it lists is there with the size and SHA-256 it gives. */
function checkedManifest(folder) {
  const manifest = JSON.parse(readFileSync(join(folder, "manifest.json"), "utf8"));
  if (manifest.id !== ID) throw new Error(`This is the package ${manifest.id}, not ${ID}.`);
  if (!/^[\w.-]+$/.test(manifest.version)) throw new Error("The manifest's version is not a version.");
  for (const { path, sha256, bytes } of manifest.files) {
    const file = resolve(folder, path);
    const inside = relative(folder, file);
    if (inside.startsWith("..") || isAbsolute(inside)) throw new Error(`${path} is outside the package.`);
    if (!existsSync(file) || !lstatSync(file).isFile()) throw new Error(`${path} is missing.`);
    const content = readFileSync(file);
    if (content.length !== bytes || createHash("sha256").update(content).digest("hex") !== sha256) {
      throw new Error(`${path} does not match the manifest. Get the release again; nothing was changed.`);
    }
  }
  return manifest;
}

/** Why the Engine counts as running on this data folder, or null. */
async function runningEngine(dataDir, port) {
  // The Engine keeps this file for as long as it has the data folder open.
  const lease = join(dataDir, "storage/.writer-lease/owner.json");
  if (existsSync(lease)) {
    const { pid } = JSON.parse(readFileSync(lease, "utf8"));
    try {
      process.kill(pid, 0);
      return `process ${pid} has this data folder open`;
    } catch (error) {
      if (error.code === "EPERM") return `process ${pid} has this data folder open`;
    }
  }
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(2000) });
    if ((await response.json())?.status === "ok") return `it answers on port ${port}`;
  } catch {
    // Nothing there, or something else.
  }
  return null;
}

function readRegistry(file) {
  if (!existsSync(file)) return { schemaVersion: 1, packages: [] };
  const registry = JSON.parse(readFileSync(file, "utf8"));
  if (registry.schemaVersion !== 1 || !Array.isArray(registry.packages)) {
    throw new Error(`${file} is not a package list this script knows. Nothing was changed.`);
  }
  return registry;
}

/** Backs the list up, then replaces it in one step. */
function writeRegistry(file, registry) {
  let backup = null;
  if (existsSync(file)) {
    backup = `${file}.before-${ID}-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    copyFileSync(file, backup);
  }
  const next = `${file}.${process.pid}.tmp`;
  writeFileSync(next, JSON.stringify(registry, null, 2), { mode: 0o600 });
  renameSync(next, file);
  return backup;
}

function install(root, folder) {
  const manifest = checkedManifest(folder);
  const registryFile = join(root, "installed.json");
  const registry = readRegistry(registryFile);
  const old = registry.packages.find((entry) => entry?.id === ID);

  const versions = join(root, "versions", ID);
  const target = join(versions, manifest.version);
  const staged = join(versions, `.${manifest.version}.${process.pid}`);
  rmSync(staged, { recursive: true, force: true });
  for (const path of ["manifest.json", ...manifest.files.map((file) => file.path)]) {
    mkdirSync(dirname(join(staged, path)), { recursive: true });
    copyFileSync(join(folder, path), join(staged, path));
  }
  checkedManifest(staged);
  rmSync(target, { recursive: true, force: true });
  renameSync(staged, target);

  const previous =
    old && old.version !== manifest.version
      ? { previousVersion: old.version, previousManifest: old.manifest }
      : old?.previousVersion && old.previousManifest
        ? { previousVersion: old.previousVersion, previousManifest: old.previousManifest }
        : {};
  const entry = {
    id: ID,
    version: manifest.version,
    manifest,
    installedAt: new Date().toISOString(),
    status: "active",
    error: null,
    readiness: "ready",
    readinessError: null,
    legacy: false,
    ...previous,
  };
  // First in the list: the Engine opens the first game whose name is in a message, and "strip poker" holds "poker" too.
  registry.packages = [entry, ...registry.packages.filter((item) => item?.id !== ID)];
  return { version: manifest.version, target, backup: writeRegistry(registryFile, registry) };
}

function uninstall(root) {
  const registryFile = join(root, "installed.json");
  const registry = readRegistry(registryFile);
  const others = registry.packages.filter((entry) => entry?.id !== ID);
  const listed = others.length < registry.packages.length;
  const backup = listed ? writeRegistry(registryFile, { ...registry, packages: others }) : null;
  const files = join(root, "versions", ID);
  const had = existsSync(files);
  rmSync(files, { recursive: true, force: true });
  return { removed: listed || had, backup };
}

async function main() {
  const { values } = parseArgs({
    options: {
      "data-dir": { type: "string" },
      uninstall: { type: "boolean", default: false },
      port: { type: "string", default: process.env.PORT || "7860" },
    },
  });
  if (!values["data-dir"]) throw new Error(USAGE);
  const dataDir = resolve(values["data-dir"]);
  if (!existsSync(join(dataDir, "storage")) && !existsSync(join(dataDir, "capability-packages"))) {
    throw new Error(`${dataDir} is not a Marinara data folder. Start the Engine once first, or check the path.`);
  }
  const running = await runningEngine(dataDir, values.port);
  if (running) throw new Error(`Marinara Engine is running (${running}). Stop it and run this again. Nothing was changed.`);

  const root = join(dataDir, "capability-packages");
  if (values.uninstall) {
    const { removed, backup } = uninstall(root);
    console.log(removed ? "Strip Poker is uninstalled." : "Strip Poker was not installed.");
    if (backup) console.log(`Backup: ${backup}`);
    return;
  }
  const { version, target, backup } = install(root, packageFolder());
  console.log(`Strip Poker ${version} is installed in ${target}`);
  if (backup) console.log(`Backup: ${backup}`);
  console.log("Start Marinara Engine, then type /strippoker in a Conversation chat, or add Strip Poker under Chat Settings → Agents in a Roleplay chat.");
}

try {
  await main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
