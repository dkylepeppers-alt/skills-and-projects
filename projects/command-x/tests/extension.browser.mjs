// End-to-end check of the built extension in Chromium against a mock Engine API.
//
//   node tests/extension.browser.mjs [--screenshot out.png]
//
// Needs Playwright with a Chromium build (not part of validate.py). The extension body runs inside the same wrapper
// the Engine serves for full-page extensions (fullPageExtensionSource), with a host shim that mirrors
// createFullPageExtensionApi (PersonalExtensionInjector.tsx): fetch, storage, managed timers, log, and the returned
// cleanup function.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { extensionFiles } from "../build.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const screenshotAt = process.argv.indexOf("--screenshot");
const screenshotPath = screenshotAt >= 0 ? process.argv[screenshotAt + 1] : null;

const files = extensionFiles();
const script = files["Command-X/extension.js"];
const css = files["Command-X/extension.css"];

// ── mock Engine ──
const chat = {
  id: "chat1",
  name: "Harbor night",
  mode: "roleplay",
  personaId: "p1",
  characterIds: ["c1", "c2"],
  metadata: { groupChatMode: "individual", roleplayCommandsEnabled: true, roleplayCommandToggles: { whisper: true } },
};
const messages = [{ id: "m0", role: "assistant", content: "Mia sets the glass down and laughs at the harbor lights." }];
const guided = [];
const books = new Map();
const entries = new Map();
const writes = [];
const failures = { entryFor: null, whisperTo: null };
let seq = 0;

const unescape = (value) => value.replace(/\\(["\\])/g, "$1");
function postMessage(raw) {
  if (raw.startsWith("/guided ")) {
    guided.push(raw);
    messages.push({ id: `m${++seq}`, role: "assistant", content: "A guided reply." });
    return;
  }
  const quiet = raw.startsWith("/send ");
  const content = quiet ? raw.slice("/send ".length) : raw;
  const activity = [...content.matchAll(/\[whisper: character="((?:\\.|[^"\\])*)" text="((?:\\.|[^"\\])*)"\]/g)].map((m) =>
    unescape(m[1]) === failures.whisperTo
      ? { command: { type: "whisper", character: unescape(m[1]), text: unescape(m[2]) }, raw: m[0], error: "roleplay.commands.errors.whisperRecipient" }
      : {
          command: { type: "whisper", character: unescape(m[1]), text: unescape(m[2]) },
          raw: m[0],
          whisperRecipient: { kind: "character", id: unescape(m[1]) === "Mia" ? "c1" : "c2" },
        },
  );
  messages.push({ id: `m${++seq}`, role: "user", content, extra: JSON.stringify({ roleplayCommandActivity: activity }) });
  if (!quiet) messages.push({ id: `m${++seq}`, role: "assistant", content: "A reply." });
}

const json = (res, value, status = 200) => {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(value === undefined ? "" : JSON.stringify(value));
};

const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  let body = "";
  for await (const chunk of req) body += chunk;
  const path = url.pathname;
  const key = `${req.method} ${path}`;
  if (path === "/") {
    res.setHeader("Content-Type", "text/html");
    res.end(`<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">
<style>:root{--background:#101018;--foreground:#eee;--card:#1b1b24;--card-foreground:#eee;--border:#3a3a48;--primary:#7c6cff;
--primary-foreground:#fff;--muted-foreground:#a1a1aa;--accent:#2a1a3e;--destructive:#e5484d}
body{margin:0;background:var(--background);color:var(--foreground);font-family:system-ui}</style>
<style>${css}</style></head><body>
<nav data-tour="panel-buttons"><button data-tour="panel-settings">Settings</button></nav>
<main style="padding:16px">Mock Marinara chat
<div class="composer-row" style="position:fixed;bottom:0;left:0;right:0;display:flex;gap:8px;padding:8px">
<textarea data-chat-composer data-chat-id="chat1" style="flex:1"></textarea>
<button class="mari-chat-send-btn" type="button">Send</button></div></main>
<script>
document.querySelector(".mari-chat-send-btn").addEventListener("click", () => {
  const box = document.querySelector("textarea[data-chat-composer]");
  const text = box.value;
  box.value = "";
  fetch("/__send", { method: "POST", body: text });
});
</script></body></html>`);
    return;
  }
  if (key === "POST /__send") {
    postMessage(body);
    return json(res, {});
  }
  if (key === "GET /api/chats/chat1") return json(res, chat);
  if (key === "GET /api/characters/c1") return json(res, { id: "c1", data: JSON.stringify({ name: "Mia" }) });
  if (key === "GET /api/characters/c2") return json(res, { id: "c2", data: JSON.stringify({ name: "Jon" }) });
  if (key === "GET /api/characters/personas/p1") return json(res, { id: "p1", name: "Dalton" });
  if (key === "GET /api/chats/chat1/game-state") return json(res, { presentCharacters: "[]" });
  if (key === "GET /api/lorebooks") return json(res, []);
  if (key === "GET /api/chats/chat1/messages") return json(res, messages.slice(-Number(url.searchParams.get("limit") || 50)));
  if (key === "PATCH /api/chats/chat1/messages/bulk-hidden") {
    writes.push({ method: "PATCH", path, body: JSON.parse(body) });
    return json(res, {});
  }
  if (req.method !== "GET") writes.push({ method: req.method, path, csrf: req.headers["x-marinara-csrf"], body: body ? JSON.parse(body) : null });
  if (key === "POST /api/lorebooks") {
    const book = { id: `book${++seq}`, ...JSON.parse(body) };
    books.set(book.id, book);
    return json(res, book);
  }
  let m = path.match(/^\/api\/lorebooks\/([^/]+)$/);
  if (m && req.method === "GET") return books.has(m[1]) ? json(res, books.get(m[1])) : json(res, { error: "Lorebook not found" }, 404);
  if (m && req.method === "PATCH") {
    books.set(m[1], { ...books.get(m[1]), ...JSON.parse(body) });
    return json(res, books.get(m[1]));
  }
  m = path.match(/^\/api\/lorebooks\/([^/]+)\/entries$/);
  if (m && req.method === "POST") {
    if (failures.entryFor && JSON.parse(body).name.endsWith(failures.entryFor)) {
      failures.entryFor = null;
      return json(res, { error: "disk full" }, 500);
    }
    const entry = { id: `entry${++seq}`, lorebookId: m[1], ...JSON.parse(body) };
    entries.set(entry.id, entry);
    return json(res, entry);
  }
  m = path.match(/^\/api\/lorebooks\/([^/]+)\/entries\/([^/]+)$/);
  if (m && req.method === "PATCH") {
    if (!entries.has(m[2])) return json(res, { error: "Entry not found" }, 404);
    entries.set(m[2], { ...entries.get(m[2]), ...JSON.parse(body) });
    return json(res, entries.get(m[2]));
  }
  if (m && req.method === "DELETE") {
    entries.delete(m[2]);
    res.statusCode = 204;
    res.end();
    return;
  }
  json(res, { error: `no mock for ${key}` }, 404);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;

// ── page ──
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 412, height: 900 }, deviceScaleFactor: 1 });
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
await page.goto(origin);
await page.evaluate(() => localStorage.setItem("marinara-active-chat-id", "chat1"));

await page.evaluate(() => {
  window.__storage = {};
  window.__marinaraRunFullPageExtension = (identity, main) => {
    const api = Object.freeze({
      version: 1,
      extension: identity,
      log: { debug() {}, info() {}, warn: console.warn, error: console.error },
      storage: {
        get: async () => structuredClone(window.__storage),
        patch: async (value) => (window.__storage = { ...window.__storage, ...structuredClone(value) }),
        clear: async () => (window.__storage = {}),
      },
      fetch: (input, init) => window.fetch(input, init),
      setTimeout: window.setTimeout.bind(window),
      clearTimeout: window.clearTimeout.bind(window),
      setInterval: window.setInterval.bind(window),
      clearInterval: window.clearInterval.bind(window),
      onCleanup() {},
    });
    window.__ready = Promise.resolve().then(() => main(api)).then((cleanup) => (window.__cleanup = cleanup));
  };
});
await page.addScriptTag({
  content: `(() => {
  "use strict";
  const extension = {"id":"ext-1","name":"Command-X","contentHash":"sha256:test"};
  const run = window.__marinaraRunFullPageExtension;
  run(extension, async (marinara) => {
    "use strict";
${script}
  });
})();`,
});
await page.evaluate(() => window.__ready);

const panel = page.getByRole("dialog", { name: "Command-X" });
const contact = (name) => panel.locator(".cx-contact", { hasText: name });
const field = (label) => panel.getByLabel(label, { exact: true });
const bubbles = () => panel.locator(".cx-thread .cx-bubble-text").allTextContents();
const status = () => panel.locator(".cx-status").textContent();

// Open, and the chat's cards are the contacts (the persona is left out).
await page.getByRole("button", { name: "Command-X", exact: true }).click();
await contact("Mia").waitFor();
assert.equal(await panel.locator(".cx-contact").count(), 2, "Mia and Jon, not the persona");
assert.equal(await panel.getByRole("button", { name: "Send" }).isDisabled(), true);

// Set 1 → Mia: a belief and a thought, with the thought moved to the top.
await field("Belief: Belief").fill("you trust me completely");
assert.match(await panel.locator(".cx-bubble-invalid").first().textContent(), /pick who it's for/, "nobody picked is an error");
await contact("Mia").click();
await field("Thought: Thought").fill("his hands are steady");
await panel.getByRole("button", { name: "Move Thought up" }).click();
await panel.getByRole("button", { name: "Move Thought up" }).click();
assert.deepEqual(await bubbles(), [
  '[whisper: character="Mia" text="{{COMMAND}} {{THOUGHT}} {{his hands are steady}}"]',
  '[whisper: character="Mia" text="{{COMMAND}} {{BELIEVE}} {{you trust me completely}}"]',
]);

// Set 2 → Jon: a basic action. A macro name is refused until reworded.
await panel.getByRole("button", { name: "Set", exact: true }).click();
assert.equal(await panel.locator(".cx-contact[data-selected=true]").count(), 0, "a new set starts with nobody picked");
await contact("Jon").click();
await field("Basic: Action").fill("user");
await panel.locator(".cx-row-error", { hasText: "The app reads {{user}} as its own macro" }).waitFor();
assert.equal(await panel.getByRole("button", { name: "Send" }).isDisabled(), true);
await field("Basic: Action").fill("leave the room");
assert.equal(await panel.getByRole("button", { name: "Send" }).isDisabled(), false);
assert.deepEqual(await panel.locator(".cx-bubble-set").allTextContents(), ["Set 1", "Set 2"]);
assert.match(await panel.locator(".cx-set-tab").first().textContent(), /^1 · Mia \(2\)$/);

// A draft in the chat box blocks Send.
await page.locator("textarea[data-chat-composer]").fill("half-typed line");
await panel.getByRole("button", { name: "Send" }).click();
await page.waitForFunction(() => /draft in it/.test(document.querySelector(".cx-status")?.textContent ?? ""));
await page.locator("textarea[data-chat-composer]").fill("");

// Send: two whispered cards, so one normal send with three whispers.
await panel.getByRole("button", { name: "Send" }).click();
await page.waitForFunction(() => window.__storage?.effectsByChat?.chat1?.recipients?.mia?.entryId, null, { timeout: 15000 });
const sent = messages.find((message) => message.role === "user");
assert.equal(
  sent.content,
  [
    '[whisper: character="Mia" text="{{COMMAND}} {{THOUGHT}} {{his hands are steady}}"]',
    '[whisper: character="Mia" text="{{COMMAND}} {{BELIEVE}} {{you trust me completely}}"]',
    '[whisper: character="Jon" text="{{COMMAND}} {{leave the room}}"]',
  ].join("\n"),
);
assert.equal(guided.length, 0);
const bookWrites = writes.filter((write) => write.path === "/api/lorebooks");
assert.equal(bookWrites.length, 1);
assert.deepEqual([bookWrites[0].body.chatId, bookWrites[0].body.name, bookWrites[0].csrf], ["chat1", "Command-X effects — Harbor night", "1"]);
let entryWrites = writes.filter((write) => /\/entries$/.test(write.path) && write.method === "POST");
assert.equal(entryWrites.length, 1, "only Mia has a lasting effect");
assert.deepEqual(entryWrites[0].body.characterFilterIds, ["c1"]);
assert.equal(entryWrites[0].body.characterFilterMode, "include");
assert.match(entryWrites[0].body.content, /Mia believes:\n- you trust me completely/);
await page.waitForFunction(() => /Sent\. 3 whispers delivered\./.test(document.querySelector(".cx-status")?.textContent ?? ""));

// Targeted: one card in an Individual group posts with /send, then asks that card to answer.
await page.getByRole("button", { name: "Command-X", exact: true }).click();
await contact("Mia").click();
await field("Memory: Timeframe").fill("last 10 minutes");
await field("Basic: Action").fill("sit down by the window");
await panel.locator(".cx-effect-person", { hasText: "Mia" }).waitFor();
await panel.getByRole("button", { name: "Send" }).click();
await page.waitForFunction(() => (window.__storage?.effectsByChat?.chat1?.recipients?.mia?.forgets ?? []).length === 1, null, { timeout: 15000 });
assert.deepEqual(guided, ['/guided respond for "Mia"']);
const quiet = messages.filter((message) => message.role === "user").at(-1);
assert.equal(
  quiet.content,
  [
    '[whisper: character="Mia" text="{{COMMAND}} {{sit down by the window}}"]',
    '[whisper: character="Mia" text="{{COMMAND}} {{FORGET}} {{timeframe=last 10 minutes}}"]',
  ].join("\n"),
);
const patches = writes.filter((write) => write.method === "PATCH" && /\/entries\//.test(write.path));
assert.equal(patches.length, 1, "Mia's existing entry is updated, not duplicated");
assert.match(patches[0].body.content, /Mia has no memory of:\n- last 10 minutes \(story time\), up to this moment: "A reply\."/);

// The panel lists the effects; removing them all deletes the entry.
await page.getByRole("button", { name: "Command-X", exact: true }).click();
const person = panel.locator(".cx-effect-person", { hasText: "Mia" });
await person.waitFor();
assert.deepEqual(await person.locator(".cx-effect-text").allTextContents(), ["believes: you trust me completely", "forgot: last 10 minutes"]);
if (screenshotPath) await page.screenshot({ path: screenshotPath, fullPage: false });
await panel.getByRole("button", { name: "Remove: believes: you trust me completely" }).click();
await page.waitForFunction(() => (window.__storage?.effectsByChat?.chat1?.recipients?.mia?.beliefs ?? [1]).length === 0);
await panel.getByRole("button", { name: "Clear every effect on Mia" }).click();
await page.waitForFunction(() => !window.__storage?.effectsByChat?.chat1?.recipients?.mia);
assert.equal(writes.filter((write) => write.method === "DELETE").length, 1);
assert.equal(entries.size, 0);
await panel.locator(".cx-effects[hidden]").waitFor({ state: "attached" });

// A book made before 1.1.1 still has the default 2048-token cap; the next write lifts it. Entries are written in
// contact order: Jon's succeeds, Mia's fails. Jon's entry id is kept, so Retry patches it instead of duplicating it.
const bookId = [...books.keys()][0];
books.set(bookId, { ...books.get(bookId), tokenBudget: 2048 });
failures.entryFor = "Mia";
await contact("Mia").click();
await contact("Jon").click();
await field("Belief: Belief").fill("the door is locked");
await panel.getByRole("button", { name: "Send" }).click();
await page.waitForFunction(() => {
  const people = window.__storage?.effectsByChat?.chat1?.recipients ?? {};
  return people.jon?.entryId && people.mia && !people.mia.entryId;
}, null, { timeout: 15000 });
await page.getByRole("button", { name: "Command-X", exact: true }).click();
await panel.locator(".cx-effects-error").waitFor();
assert.equal(books.get(bookId).tokenBudget, 0);
assert.ok(writes.some((write) => write.method === "PATCH" && write.path === `/api/lorebooks/${bookId}` && write.body.tokenBudget === 0));
assert.equal(entries.size, 1, "Jon's entry was written before Mia's failed");
const jonEntry = await page.evaluate(() => window.__storage.effectsByChat.chat1.recipients.jon.entryId);
assert.ok(entries.has(jonEntry), "the written entry is remembered");
await panel.getByRole("button", { name: "Retry" }).click();
await page.waitForFunction(() => window.__storage?.effectsByChat?.chat1?.recipients?.mia?.entryId, null, { timeout: 15000 });
assert.equal(entries.size, 2, "no duplicate for Jon");
assert.ok(entries.has(jonEntry));

// A whisper the app rejects is not recorded.
failures.whisperTo = "Jon";
await contact("Jon").click();
await field("Belief: Belief").fill("the ship sails at dawn");
await panel.getByRole("button", { name: "Send" }).click();
await page.waitForFunction(() => /Whisper not delivered: Jon/.test(document.querySelector(".cx-status")?.textContent ?? ""), null, { timeout: 15000 });
await page.waitForTimeout(300);
assert.doesNotMatch(entries.get(jonEntry).content, /ship sails/);
assert.equal(await page.evaluate(() => window.__storage.effectsByChat.chat1.recipients.jon.beliefs.length), 1);

// Cleanup removes everything the extension added.
await page.evaluate(async () => window.__cleanup());
assert.equal(await page.locator(".cx-launcher, .cx-root").count(), 0);
// The one expected console error is the browser logging the mock's deliberate 500 for Mia's entry.
const expected500 = (text) => /status of 500/.test(text);
assert.equal(errors.filter(expected500).length, 1);
assert.deepEqual(errors.filter((text) => !expected500(text)), [], `page errors: ${errors.join("; ")}`);

await browser.close();
server.close();
console.log(`extension browser check passed (${writes.length} write request(s), ${messages.length} messages)`);
