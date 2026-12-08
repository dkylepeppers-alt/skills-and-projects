// Offline checks for Command-X: the core logic, the built script, the ZIP and the lorebook.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { extensionFiles, extensionScript, outputFiles, storedZip } from "../build.mjs";
import {
  COMMAND_TYPE_IDS,
  EFFECTS_LONG_LIST,
  EXPIRING_FORMAT,
  addEffects,
  anchorExcerpt,
  buildPayloadBody,
  buildPayloadLines,
  cleanField,
  composeSets,
  deliveredLasting,
  effectsBookBody,
  effectsEntryBody,
  effectsEntryContent,
  expiryEligible,
  lastingItems,
  loadExpiring,
  moveItem,
  normalizeEffects,
  payloadMacroError,
  payloadMacroWarning,
  pruneChatMaps,
  removeEffect,
  resolveRouting,
  whisperAvailability,
} from "../src/extension/core.js";

const mia = { name: "Mia", card: "Mia", cardId: "c1" };
const jon = { name: "Jon", card: "Jon", cardId: "c2" };
const npc = { name: "Old Harbormaster" };

test("new sets list inner state first, then the action, then forgetting", () => {
  assert.deepEqual(COMMAND_TYPE_IDS, ["belief", "emotion", "thought", "basic", "memory"]);
});

test("the macro guard catches what the 2.5.3 macro engine would rewrite", () => {
  for (const value of [
    "user", "Character", "speaker", "publicFace", "personaPublicFace", "datetime", "timezone", "persona_about",
    "lastGenerationType", "uppercase", "trimStart", "#if x", "/if", "@reasoning", "random:1:10", "roll:2d6",
    "getvar::mood", "var.mood", "agent::tracker", "outlet::scene", "persona-abc123", "V1StGXR8_Z5jdHi6B-myT",
    "banned", "banned from leaving", "Banned words",
  ]) {
    assert.ok(payloadMacroError(value), `${value} should be refused`);
  }
  for (const value of ["stand up and turn around", "I left the stove on", "you trust me completely", "dance slowly", "bannedwords are fine"]) {
    assert.equal(payloadMacroError(value), null, value);
    assert.equal(payloadMacroWarning(value), null, value);
  }
  assert.match(payloadMacroWarning("dance"), /variable is named "dance"/);
  assert.equal(payloadMacroWarning("user"), null, "an error is not also a warning");
  assert.equal(buildPayloadBody({ type: "basic", action: "user" }).error, "The app reads {{user}} as its own macro. Reword it.");
  assert.match(buildPayloadBody({ type: "thought", thought: "#if she" }).error, /can't start with "#"/);
});

test("braces never survive into a payload", () => {
  assert.equal(cleanField("a}"), "a");
  assert.equal(cleanField("{{user}} waves {"), "user waves");
  assert.equal(buildPayloadBody({ type: "basic", action: "wave }" }).body, "{{wave}}");
});

test("every line names a recipient; nobody picked is an error", () => {
  assert.equal(buildPayloadLines({ type: "basic", action: "sit down" }, []).error, "Pick who it's for.");
  assert.deepEqual(buildPayloadLines({ type: "basic", action: "sit down" }, [npc]).lines, [
    "{{COMMAND}} {{to=Old Harbormaster}} {{sit down}}",
  ]);
});

test("command sets send different commands to different people in one message", () => {
  const sets = [
    { recipients: [mia], specs: [{ type: "belief", proposition: "you trust me" }, { type: "thought", thought: "his hands" }] },
    { recipients: [jon, npc], specs: [{ type: "basic", action: "leave the room" }] },
    { recipients: [npc], specs: [] },
  ];
  const whispered = composeSets(sets, { whisper: true });
  assert.deepEqual(whispered.errors, []);
  assert.deepEqual(whispered.groups.map((group) => group.index), [0, 1], "a set without commands is skipped");
  assert.deepEqual(whispered.lines, [
    '[whisper: character="Mia" text="{{COMMAND}} {{BELIEVE}} {{you trust me}}"]',
    '[whisper: character="Mia" text="{{COMMAND}} {{THOUGHT}} {{his hands}}"]',
    '[whisper: character="Jon" text="{{COMMAND}} {{leave the room}}"]',
    "{{COMMAND}} {{to=Old Harbormaster}} {{leave the room}}",
  ]);
  const open = composeSets(sets, { whisper: false });
  assert.equal(open.lines[0], "{{COMMAND}} {{to=Mia}} {{BELIEVE}} {{you trust me}}");
  const missing = composeSets([{ recipients: [], specs: [{ type: "basic", action: "sit" }] }], {});
  assert.deepEqual(missing.errors, ["Set 1: pick who it's for."]);
  assert.deepEqual(missing.lines, []);
});

test("rows move up and down within a set", () => {
  const rows = [{ id: "a" }, { id: "b" }, { id: "c" }];
  assert.deepEqual(moveItem(rows, "c", -1).map((row) => row.id), ["a", "c", "b"]);
  assert.deepEqual(moveItem(rows, "a", 1).map((row) => row.id), ["b", "a", "c"]);
  assert.equal(moveItem(rows, "a", -1), rows, "out of range leaves the list alone");
});

test("routing still follows the chat's Whisper setting and group mode", () => {
  const chat = { mode: "roleplay", metadata: { roleplayCommandsEnabled: true, roleplayCommandToggles: { whisper: true } } };
  assert.deepEqual(resolveRouting("whisper", whisperAvailability(chat), "individual"), { whisper: true, reason: null });
  assert.equal(resolveRouting("whisper", whisperAvailability(chat), "merged").reason, "merged");
  assert.equal(resolveRouting("whisper", whisperAvailability({ mode: "conversation" }), null).reason, "conversation");
  assert.equal(resolveRouting("prefix", whisperAvailability(chat), null).reason, "override");
});

test("expiry never hides visible text, and lasting commands only once recorded", () => {
  assert.equal(expiryEligible({ types: ["basic", "thought"] }), true);
  assert.equal(expiryEligible({ types: ["basic"], visibleText: "Hi there." }), false);
  assert.equal(expiryEligible({ types: ["belief"], recorded: false }), false);
  assert.equal(expiryEligible({ types: ["memory", "emotion"], recorded: true }), true);
});

test("the active-effects record keeps beliefs and forgotten time per person", () => {
  const sets = [
    { recipients: [mia, npc], specs: [{ type: "belief", proposition: "you trust me" }, { type: "basic", action: "sit" }] },
    { recipients: [mia], specs: [{ type: "memory", timeframe: "last 10 minutes" }] },
  ];
  const items = lastingItems(sets);
  assert.deepEqual(
    items.map((item) => [item.key, item.type, item.text, item.cardId ?? null]),
    [
      ["mia", "belief", "you trust me", "c1"],
      ["old harbormaster", "belief", "you trust me", null],
      ["mia", "memory", "last 10 minutes", "c1"],
    ],
  );
  let n = 0;
  const newId = () => `e${++n}`;
  const anchor = `${"x ".repeat(200)}She set the glass down and laughed. [whisper: character="Mia" text="secret"]`;
  const first = addEffects(null, items, { at: "t1", anchor, newId });
  assert.deepEqual([...first.changed].sort(), ["mia", "old harbormaster"]);
  const record = first.record;
  assert.equal(record.recipients.mia.beliefs.length, 1);
  assert.equal(record.recipients.mia.forgets[0].text, "last 10 minutes");
  assert.ok(record.recipients.mia.forgets[0].anchor.endsWith("She set the glass down and laughed."), "anchor drops whisper tags");
  assert.ok(record.recipients.mia.forgets[0].anchor.length <= 161);

  const again = addEffects(record, [{ key: "mia", name: "Mia", type: "belief", text: "You trust me" }], { newId });
  assert.equal(again.record.recipients.mia.beliefs.length, 1, "the same belief is not repeated");
  assert.deepEqual([...again.changed], ["mia"], "a reassertion is still written, so a lost entry comes back");

  const content = effectsEntryContent(record.recipients.mia);
  assert.match(content, /^Active Command-X effects for Mia\. Private to Mia/);
  assert.match(content, /"you" is Mia and "I" or "me" is \{\{user\}\}/);
  assert.match(content, /Mia believes:\n- you trust me/);
  assert.match(content, /Mia has no memory of:\n- last 10 minutes \(story time\), up to this moment: "/);

  const body = effectsEntryBody(record.recipients.mia);
  assert.deepEqual(
    [body.constant, body.locked, body.position, body.characterFilterMode, body.characterFilterIds],
    [true, true, 0, "include", ["c1"]],
  );
  assert.equal(effectsEntryBody(record.recipients["old harbormaster"]).characterFilterMode, "any", "no card, no filter");
  assert.deepEqual(effectsBookBody("chat1", "Harbor night"), {
    name: "Command-X effects — Harbor night",
    description: "Lasting Command-X beliefs and forgotten time for one chat. Kept by the Command-X extension.",
    category: "world",
    chatId: "chat1",
    enabled: true,
    tokenBudget: 0,
    tags: ["command-x"],
  });

  const beliefId = record.recipients.mia.beliefs[0].id;
  const removed = removeEffect(record, "mia", beliefId).record;
  assert.equal(removed.recipients.mia.beliefs.length, 0);
  assert.equal(removed.recipients.mia.forgets.length, 1);
  const cleared = removeEffect(record, "mia", null).record;
  assert.equal(cleared.recipients.mia.forgets.length, 0);
  assert.deepEqual(normalizeEffects({ recipients: { bad: { name: "" }, ok: { name: "Ok", beliefs: [{ id: "1", text: "x" }] } } }).recipients.ok.beliefs, [
    { id: "1", text: "x" },
  ]);
});

test("a reasserted belief moves to the end, and nothing is evicted", () => {
  let n = 0;
  const newId = () => `e${++n}`;
  const belief = (text) => ({ key: "mia", name: "Mia", type: "belief", text });
  let record = addEffects(null, [belief("I am your friend")], { newId }).record;
  record = addEffects(record, [belief("I am a stranger to you")], { newId }).record;
  record = addEffects(record, [belief("I am your friend")], { newId }).record;
  assert.deepEqual(record.recipients.mia.beliefs.map((item) => item.text), ["I am a stranger to you", "I am your friend"]);
  assert.equal(record.recipients.mia.beliefs[1].id, "e1", "the held belief keeps its id");
  const many = Array.from({ length: EFFECTS_LONG_LIST + 3 }, (_, i) => ({ key: "mia", name: "Mia", type: "memory", text: `hour ${i}` }));
  record = addEffects(record, many, { newId }).record;
  assert.equal(record.recipients.mia.forgets.length, EFFECTS_LONG_LIST + 3);
  assert.equal(record.recipients.mia.forgets[0].text, "hour 0");
});

test("only lasting items that reached their recipient are recorded", () => {
  const items = lastingItems([
    { recipients: [mia, jon, npc], specs: [{ type: "belief", proposition: "you trust me" }] },
  ]);
  assert.deepEqual(items.map((item) => item.card ?? null), ["Mia", "Jon", null]);
  const extra = {
    roleplayCommandActivity: [
      { command: { type: "whisper", character: "Mia" }, whisperRecipient: { kind: "character", id: "c1" } },
      { command: { type: "whisper", character: "Jon" }, error: "roleplay.commands.errors.whisperRecipient" },
    ],
  };
  const reached = deliveredLasting(items, { whisper: true, extra });
  assert.deepEqual(reached.items.map((item) => item.name), ["Mia", "Old Harbormaster"], "open lines always count");
  assert.equal(reached.dropped, 1);
  assert.equal(deliveredLasting(items, { whisper: true, extra: {} }).dropped, 2, "no saved activity, no whispered effect");
  assert.deepEqual(deliveredLasting(items, { whisper: false, extra: {} }), { items, dropped: 0 }, "open-line routing sends everything");
});

test("a saved expiry queue is reused only in the current format and while expiry is on", () => {
  const queue = [{ chatId: "chat1", messageId: "m1" }, { chatId: "", messageId: "m2" }];
  assert.deepEqual(loadExpiring({ expiring: queue, expiringFormat: EXPIRING_FORMAT }, true), [queue[0]]);
  assert.deepEqual(loadExpiring({ expiring: queue }, true), [], "a 1.0.0 queue is dropped");
  assert.deepEqual(loadExpiring({ expiring: queue, expiringFormat: EXPIRING_FORMAT }, false), [], "expiry off drops it");
});

test("anchors are short, one line, and keep the end of the message", () => {
  assert.equal(anchorExcerpt("  one\n two  "), "one two");
  assert.equal(anchorExcerpt(""), "");
  const long = anchorExcerpt(`${"word ".repeat(100)}final line here.`, 40);
  assert.ok(long.startsWith("…") && long.endsWith("final line here."));
});

test("per-chat settings keep only the most recently used chats", () => {
  const maps = { addedByChat: { a: ["x"], b: ["y"], c: ["z"] }, routingByChat: { a: "prefix", d: "whisper" } };
  const { maps: pruned, touched } = pruneChatMaps(maps, { a: 3, b: 2, c: 1 }, 2);
  assert.deepEqual(Object.keys(pruned.addedByChat).sort(), ["a", "b"]);
  assert.deepEqual(pruned.routingByChat, { a: "prefix" }, "an untouched chat counts as oldest");
  assert.deepEqual(Object.keys(touched).sort(), ["a", "b"]);
});

test("the built script parses inside the Engine's full-page wrapper and only talks to the app's API", () => {
  const script = extensionScript();
  assert.doesNotThrow(() => new Function(`return (async (marinara) => {\n"use strict";\n${script}\n});`));
  assert.ok(!/^\s*(export|import)\b/m.test(script));
  assert.ok(!/(^|[^.\w])fetch\(/m.test(script), "network only through marinara.fetch");
  assert.ok(script.includes('"x-marinara-csrf": "1"'), "writes carry the CSRF header");
  const manifest = JSON.parse(extensionFiles()["Command-X/manifest.json"]);
  assert.equal(manifest.config.version, "1.1.1");
  assert.deepEqual(manifest.config.capabilities, ["full_page_access"]);
});

test("the ZIP is reproducible and holds the Engine's export layout", () => {
  const a = outputFiles()["Command-X.personal-extension.zip"];
  const b = outputFiles()["Command-X.personal-extension.zip"];
  assert.ok(a.equals(b));
  const text = a.toString("latin1");
  for (const name of ["manifest.json", "extension.js", "extension.css"]) assert.ok(text.includes(`Personal Extensions/Command-X/${name}`));
  assert.equal(storedZip([]).length, 22);
});

test("the lorebook keeps every v1.0.0 id and setting, adds the depth reminder, and drops onset wording", () => {
  const base = new URL("../", import.meta.url);
  const before = JSON.parse(readFileSync(new URL("releases/v1.0.0/Command-X.marinara.json", base), "utf8")).data;
  const after = JSON.parse(readFileSync(new URL("src/lorebook/Command-X.marinara.json", base), "utf8")).data;
  assert.equal(after.lorebook.id, before.lorebook.id);
  assert.deepEqual(after.folders, before.folders);
  const ignore = new Set(["content", "description", "updatedAt"]);
  for (const old of before.entries) {
    const now = after.entries.find((entry) => entry.id === old.id);
    assert.ok(now, `entry ${old.name} kept`);
    for (const [key, value] of Object.entries(old)) if (!ignore.has(key)) assert.deepEqual(now[key], value, `${old.name}.${key}`);
  }
  assert.equal(after.entries.length, before.entries.length + 1);
  const reminder = after.entries.find((entry) => !before.entries.some((old) => old.id === entry.id));
  assert.deepEqual([reminder.position, reminder.depth, reminder.role, reminder.constant], [2, 0, "system", true]);
  assert.equal(reminder.id.length, 21);

  const text = Object.fromEntries(after.entries.map((entry) => [entry.name, entry.content]));
  assert.ok(!/surfaces as their own|surprised by the intensity|"I just felt like it"\)/.test(Object.values(text).join("\n")));
  assert.match(text["Portrayal rules"], /Never write an onset or an origin/);
  assert.match(text["Portrayal rules"], /Never write a \{\{COMMAND\}\} line yourself/);
  assert.match(text["Command syntax sheet"], /Private delivery: a private whisper whose text begins with \{\{COMMAND\}\}/);
  assert.match(text["Command syntax sheet"], /"you" is the recipient and "I" or "me" is \{\{user\}\}/);
  assert.match(text["Command syntax sheet"], /A line with no to= goes to the character \{\{user\}\} is addressing/);
  assert.match(text["Belief playbook"], /replaces only an earlier belief it contradicts/);
  assert.match(text["Memory playbook"], /Measure it in story time/);
  for (const name of ["Belief playbook", "Memory playbook"]) assert.match(text[name], /Active Command-X effects/);
});
