import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { packageFolder, project } from "./helpers.mjs";

const made = [];
after(() => made.forEach((folder) => rmSync(folder, { recursive: true, force: true })));
const POKER = { id: "poker", version: "1.0.10", manifest: { id: "poker", files: [] }, status: "active" };

/** A release folder and a data folder with Poker in it. */
function setup() {
  const root = mkdtempSync(join(tmpdir(), "strip-poker-install-"));
  made.push(root);
  const [release, data] = [join(root, "release"), join(root, "data")];
  cpSync(packageFolder, join(release, "package"), { recursive: true });
  cpSync(join(project, "install.mjs"), join(release, "install.mjs"));
  const packages = join(data, "capability-packages");
  mkdirSync(join(data, "storage"), { recursive: true });
  mkdirSync(join(packages, "versions/poker/1.0.10"), { recursive: true });
  writeFileSync(join(packages, "versions/poker/1.0.10/server.mjs"), "poker");
  writeFileSync(join(packages, "installed.json"), JSON.stringify({ schemaVersion: 1, packages: [POKER] }));
  return { release, data, packages, registry: () => JSON.parse(readFileSync(join(packages, "installed.json"), "utf8")) };
}
// Port 9 answers nothing, so an Engine on this computer does not disturb the tests.
const run = ({ release, data }, ...args) =>
  new Promise((done) => {
    execFile(process.execPath, [join(release, "install.mjs"), "--data-dir", data, "--port", "9", ...args], (error, stdout, stderr) =>
      done({ code: error?.code ?? 0, stdout, stderr }),
    );
  });
const backups = ({ packages }) => readdirSync(packages).filter((name) => name.includes(".before-strip-poker-"));

test("it installs beside Poker, first in the list, after a backup", async () => {
  const place = setup();
  const result = await run(place);
  assert.equal(result.code, 0, result.stderr);
  const manifest = JSON.parse(readFileSync(join(packageFolder, "manifest.json"), "utf8"));
  const [entry, poker] = place.registry().packages;
  const { installedAt, ...rest } = entry;
  assert.ok(!Number.isNaN(Date.parse(installedAt)));
  assert.deepEqual(rest, {
    id: "strip-poker", version: manifest.version, manifest, status: "active", error: null, readiness: "ready", readinessError: null, legacy: false,
  });
  assert.deepEqual(poker, POKER);
  const files = readdirSync(join(place.packages, "versions/strip-poker", manifest.version)).sort();
  assert.deepEqual(files, ["manifest.json", ...manifest.files.map((file) => file.path)].sort());
  assert.equal(readFileSync(join(place.packages, "versions/poker/1.0.10/server.mjs"), "utf8"), "poker");
  const [backup] = backups(place);
  assert.deepEqual(JSON.parse(readFileSync(join(place.packages, backup), "utf8")).packages, [POKER]);
});

test("a newer version remembers the one it replaces; the same version again does not", async () => {
  const place = setup();
  const old = { ...POKER, id: "strip-poker", version: "0.9.0", manifest: { id: "strip-poker", version: "0.9.0" } };
  writeFileSync(join(place.packages, "installed.json"), JSON.stringify({ schemaVersion: 1, packages: [POKER, old] }));
  for (let i = 0; i < 2; i++) {
    assert.equal((await run(place)).code, 0);
    const { packages } = place.registry();
    assert.deepEqual(packages.map((entry) => entry.id), ["strip-poker", "poker"]);
    assert.equal(packages[0].previousVersion, "0.9.0");
    assert.deepEqual(packages[0].previousManifest, old.manifest);
  }
});

test("a file that is not the manifest's stops it before anything changes", async () => {
  const place = setup();
  writeFileSync(join(place.release, "package/client.js"), "changed");
  const result = await run(place);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /client\.js does not match the manifest/);
  assert.deepEqual(place.registry().packages, [POKER]);
  assert.equal(existsSync(join(place.packages, "versions/strip-poker")), false);
  assert.deepEqual(backups(place), []);
});

test("it refuses while the Engine has the data folder open, or answers on the port", async () => {
  const place = setup();
  const engine = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"]);
  const lease = join(place.data, "storage/.writer-lease");
  mkdirSync(lease);
  writeFileSync(join(lease, "owner.json"), JSON.stringify({ pid: engine.pid }));
  const open = await run(place);
  await new Promise((done) => engine.once("exit", done).kill());
  assert.equal(open.code, 1);
  assert.match(open.stderr, new RegExp(`process ${engine.pid} has this data folder open`));

  const server = createServer((_, response) => response.end('{"status":"ok"}'));
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const answers = await run(place, "--port", String(server.address().port));
  await new Promise((done) => server.close(done));
  assert.equal(answers.code, 1);
  assert.match(answers.stderr, /Marinara Engine is running/);
  assert.deepEqual(place.registry().packages, [POKER]);

  // The lease of an Engine that has ended does not count.
  assert.equal((await run(place)).code, 0);
});

test("--uninstall takes out Strip Poker and nothing else", async () => {
  const place = setup();
  await run(place);
  const result = await run(place, "--uninstall");
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(place.registry().packages, [POKER]);
  assert.deepEqual(readdirSync(join(place.packages, "versions")), ["poker"]);
  assert.match((await run(place, "--uninstall")).stdout, /was not installed/);
});

test("a folder that is not a Marinara data folder is refused", async () => {
  const place = setup();
  const result = await run({ ...place, data: place.release });
  assert.equal(result.code, 1);
  assert.match(result.stderr, /is not a Marinara data folder/);
});
