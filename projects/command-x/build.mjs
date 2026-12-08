#!/usr/bin/env node
// Assemble Command-X from src/ into build/.
//
//   node build.mjs                    -> build/ (ignored by Git)
//   node build.mjs --release 1.1.0    -> also copies the outputs to releases/v1.1.0/ with SHA256SUMS
//
// Outputs:
//   Command-X/                              External Extension folder (Import Extension Folder)
//   Command-X.personal-extension.zip        the same extension as a ZIP, in the Engine's own export layout
//   Command-X.marinara.json                 the lorebook (Lorebooks -> Import)
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32 } from "node:zlib";

const ROOT = dirname(fileURLToPath(import.meta.url));
const EXT_SRC = join(ROOT, "src", "extension");
const LORE_SRC = join(ROOT, "src", "lorebook", "Command-X.marinara.json");
export const EXTENSION_FOLDER = "Command-X";

/** core.js with its `export` keywords removed, then panel.js: one script body for the page wrapper. */
export function extensionScript() {
  const core = readFileSync(join(EXT_SRC, "core.js"), "utf8").replace(/^export (?=(const|function|async function) )/gm, "");
  if (/^\s*(export|import)\b/m.test(core)) throw new Error("core.js may only use `export const|function` declarations");
  const panel = readFileSync(join(EXT_SRC, "panel.js"), "utf8");
  if (/^\s*(export|import)\b/m.test(panel)) throw new Error("panel.js runs inside the extension wrapper; no import/export");
  return `// Command-X — built from src/extension by build.mjs. Edit the sources, not this file.\n${core}\n${panel}`;
}

export function extensionFiles() {
  return {
    [`${EXTENSION_FOLDER}/manifest.json`]: readFileSync(join(EXT_SRC, "manifest.json"), "utf8"),
    [`${EXTENSION_FOLDER}/extension.js`]: extensionScript(),
    [`${EXTENSION_FOLDER}/extension.css`]: readFileSync(join(EXT_SRC, "extension.css"), "utf8"),
  };
}

/** A stored (uncompressed) ZIP with fixed timestamps, so the bytes and checksum are reproducible. */
export function storedZip(entries) {
  const DOS_TIME = 0; // 00:00:00
  const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1; // 2026-01-01
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, content] of entries) {
    const nameBytes = Buffer.from(name, "utf8");
    const data = Buffer.from(content, "utf8");
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBytes, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBytes);
    offset += local.length + nameBytes.length + data.length;
  }
  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

export function outputFiles() {
  const extension = extensionFiles();
  const zipEntries = Object.entries(extension).map(([path, content]) => [
    // The Engine's own export layout: Personal Extensions/<name>/...
    path.replace(`${EXTENSION_FOLDER}/`, "Personal Extensions/Command-X/"),
    content,
  ]);
  return {
    ...extension,
    "Command-X.personal-extension.zip": storedZip(zipEntries),
    "Command-X.marinara.json": readFileSync(LORE_SRC, "utf8"),
  };
}

function write(dir, files) {
  for (const [path, content] of Object.entries(files)) {
    const target = join(dir, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
}

function main() {
  const args = process.argv.slice(2);
  const releaseAt = args.indexOf("--release");
  const version = releaseAt >= 0 ? args[releaseAt + 1] : null;
  if (releaseAt >= 0 && !/^\d+\.\d+\.\d+$/.test(version ?? "")) throw new Error("--release needs a semver version");
  const manifestVersion = JSON.parse(readFileSync(join(EXT_SRC, "manifest.json"), "utf8")).config.version;
  if (version && version !== manifestVersion) throw new Error(`manifest says ${manifestVersion}, release asks for ${version}`);

  const files = outputFiles();
  const build = join(ROOT, "build");
  rmSync(build, { recursive: true, force: true });
  write(build, files);
  console.log(`Built ${Object.keys(files).length} files into ${relative(process.cwd(), build) || "."}/`);

  if (version) {
    const release = join(ROOT, "releases", `v${version}`);
    if (existsSync(release)) throw new Error(`releases/v${version} exists; archived releases are never overwritten`);
    write(release, files);
    const sums = Object.entries(files)
      .map(([path, content]) => `${createHash("sha256").update(content).digest("hex")}  ${path}`)
      .sort((a, b) => a.slice(66).localeCompare(b.slice(66)))
      .join("\n");
    writeFileSync(join(release, "SHA256SUMS"), `${sums}\n`);
    console.log(`Released to releases/v${version}/ with SHA256SUMS`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
