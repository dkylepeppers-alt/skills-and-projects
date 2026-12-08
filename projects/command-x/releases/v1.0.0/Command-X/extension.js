// Command-X for Marinara Engine 2.5.1
// Personal Extension, runtime "client", capability "full_page_access".
// Marinara wraps this file in `async (marinara) => { ... }` (packages/server/src/routes/personal-extensions.routes.ts,
// fullPageExtensionSource), so top-level await and the final `return cleanup` are valid here.

// ── Routing ───────────────────────────────────────────────────────────────────
// Default for the panel's per-chat Delivery switch (saved in marinara.storage):
// "whisper" = Auto (default): a recipient that is a character card gets a private Roleplay whisper tag
//             [whisper: character="<card>" text="{{COMMAND}} <payload>"] when the chat is a Roleplay chat with
//             Whisper on and is solo or an Individual group. Everyone else, and card recipients when Whisper is off
//             or the group is Merged, get the open line {{COMMAND}} {{to=<Name>}} <payload>. With exactly one card
//             whispered in an Individual group, Send posts with the app's /send and then asks that card to answer
//             with the app's /guided respond for "<card>", so the app runs and shows the reply itself.
// "prefix"  = Open line only: every recipient gets {{COMMAND}} {{to=<Name>}} <payload>.
const ROUTING = "whisper";

// ── Payload format ────────────────────────────────────────────────────────────
// "<Name>" is replaced by the recipient's name; the tag goes right after COMMAND_TOKEN.
const RECIPIENT_TEMPLATE = "{{to=<Name>}}";
const COMMAND_TOKEN = "{{COMMAND}}";
// Private line for a character card, read by the Engine's Roleplay "whisper" command
// (packages/server/src/services/generation/roleplay-commands.ts). <Card> and <Text> are quote-escaped on fill.
const WHISPER_TEMPLATE = '[whisper: character="<Card>" text="<Text>"]';
// The Engine reads at most 24 Roleplay commands per message (roleplay-commands.ts parseCommands); more are dropped.
const MAX_WHISPERS_PER_MESSAGE = 24;

// ── payload builder ──────────────────────────────────────────────────────────
const COMMAND_TYPES = Object.freeze([
  { id: "basic", label: "Basic" },
  { id: "emotion", label: "Emotion" },
  { id: "memory", label: "Memory" },
  { id: "belief", label: "Belief" },
  { id: "thought", label: "Thought" },
]);

// Names the app's macro engine replaces when they sit alone in {{…}} (shared/src/utils/macro-engine.ts, checked
// against resolveMacros in v2.5.1; case-insensitive). History messages are macro-resolved before the model sees them.
const APP_MACRO_NAMES = new Set([
  "appearance", "backstory", "char", "char_about", "characters", "charname", "charnamephonetic", "charphonetic",
  "charposthistory", "charsysinfo", "chatid", "convo_behavior", "convo_display", "date", "description", "example",
  "group", "idle_duration", "input", "isotime", "model", "newline", "noop", "original", "persona",
  "personaappearance", "personabackstory", "personadescription", "personapersonality", "personascenario",
  "personality", "random", "reasoning", "scenario", "time", "trim",
  "user", "username", "usernamephonetic", "userphonetic", "weekday",
]);

/** True when {{value}} would be swapped by the app: a macro name, a ::-argument macro, a {{// comment}}, {{roll:…}}. */
function isAppMacro(value) {
  const v = String(value ?? "").trim().toLowerCase();
  return APP_MACRO_NAMES.has(v) || v.includes("::") || v.startsWith("//") || /^roll:/.test(v);
}

/** One-line field text: no newlines and no stray macro braces, so a field can't break the line's syntax. */
function cleanField(value) {
  return String(value ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\{\{|\}\}/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Quoted-parameter escaping the Engine decodes (character-commands.ts decodeQuotedParamValue): \\ and \". */
function escapeQuoted(value) {
  return String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function recipientToken(name) {
  const clean = cleanField(name);
  return clean ? RECIPIENT_TEMPLATE.split("<Name>").join(clean) : "";
}

const macroError = (value) => `The app replaces {{${value}}} with its own text. Reword it.`;

/** The part of a payload after {{COMMAND}} (and the recipient tag). Returns { body } or { error }. */
function buildPayloadBody(spec) {
  const type = spec && spec.type;
  if (type === "basic") {
    const action = cleanField(spec.action);
    if (!action) return { error: "Type the action." };
    if (isAppMacro(action)) return { error: macroError(action) };
    return { body: `{{${action}}}` };
  }
  if (type === "emotion") {
    const state = cleanField(spec.state);
    if (!state) return { error: "Type the emotion." };
    const target = cleanField(spec.target);
    return { body: target ? `{{EMOTION=${state}}} {{target=${target}}}` : `{{EMOTION=${state}}}` };
  }
  if (type === "memory") {
    const timeframe = cleanField(spec.timeframe);
    if (!timeframe) return { error: "Type the timeframe." };
    return { body: `{{FORGET}} {{timeframe=${timeframe}}}` };
  }
  if (type === "belief") {
    const proposition = cleanField(spec.proposition);
    if (!proposition) return { error: "Type the belief." };
    if (isAppMacro(proposition)) return { error: macroError(proposition) };
    return { body: `{{BELIEVE}} {{${proposition}}}` };
  }
  if (type === "thought") {
    const thought = cleanField(spec.thought);
    if (!thought) return { error: "Type the thought." };
    if (isAppMacro(thought)) return { error: macroError(thought) };
    return { body: `{{THOUGHT}} {{${thought}}}` };
  }
  return { error: "Pick a command type." };
}

/**
 * Recipients as { name, card? }: `card` is the exact character-card name when the recipient is a card in the chat.
 * Plain strings are cardless names. Unique by name (case-insensitive), in the order given.
 */
function normalizeRecipients(recipients) {
  const seen = new Set();
  const out = [];
  for (const raw of Array.isArray(recipients) ? recipients : []) {
    const item = typeof raw === "string" ? { name: raw } : raw || {};
    const name = cleanField(item.name);
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    const card = typeof item.card === "string" ? item.card.replace(/[\r\n]+/g, " ").trim() : "";
    out.push(card ? { name, card } : { name });
  }
  return out;
}

function openLine(body, name) {
  return name ? `${COMMAND_TOKEN} ${recipientToken(name)} ${body}` : `${COMMAND_TOKEN} ${body}`;
}

function whisperLine(body, card) {
  return WHISPER_TEMPLATE.split("<Card>")
    .join(escapeQuoted(card))
    .split("<Text>")
    .join(escapeQuoted(`${COMMAND_TOKEN} ${body}`));
}

/**
 * One line per recipient. Card recipients get a whisper tag when `whisper` is true, otherwise the open to= line;
 * cardless recipients always get the open line; nobody selected gives one untagged open line.
 * Returns { lines, error }.
 */
function buildPayloadLines(spec, recipients, { whisper = false } = {}) {
  const { body, error } = buildPayloadBody(spec);
  if (error) return { lines: [], error };
  const list = normalizeRecipients(recipients);
  if (!list.length) return { lines: [openLine(body, "")], error: null };
  return {
    lines: list.map((recipient) =>
      whisper && recipient.card ? whisperLine(body, recipient.card) : openLine(body, recipient.name),
    ),
    error: null,
  };
}

const isWhisperLine = (line) => typeof line === "string" && line.startsWith("[whisper");
const countWhispers = (lines) => lines.filter(isWhisperLine).length;

/** The full chat message: optional visible text plus payload lines, one per line, in written order. */
function composeMessage({ visibleText = "", visiblePosition = "before", lines = [] } = {}) {
  const visible = String(visibleText ?? "").trim();
  const payload = lines.filter((line) => typeof line === "string" && line.trim());
  if (!visible) return payload.join("\n");
  return visiblePosition === "after" ? [...payload, visible].join("\n") : [visible, ...payload].join("\n");
}

/**
 * Whether the Engine will turn a user's [whisper] tag into a private whisper in this chat. Mirrors
 * isRoleplayCommandEnabled(metadata, "whisper") (shared/src/types/roleplay-command.ts) and the Roleplay-only
 * user-command preparer (server/src/services/storage/chats.storage.ts userRoleplayPreparer).
 * Returns { enabled, reason }: reason is "mode" | "commands" | "toggle" | null.
 */
function whisperAvailability(chat) {
  // Whispers are a Roleplay command: the server reads them only in Roleplay chats (chats.storage.ts
  // userRoleplayPreparer). A DM is a Conversation-mode chat, so it gets open {{to=}} lines instead.
  if (chat && chat.mode === "conversation") return { enabled: false, reason: "conversation" };
  if (!chat || chat.mode !== "roleplay") return { enabled: false, reason: "mode" };
  const metadata = chat.metadata && typeof chat.metadata === "object" ? chat.metadata : {};
  const commandsOn =
    metadata.roleplayCommandsEnabled === true ||
    (metadata.roleplayCommandsEnabled === undefined && metadata.roleplayDmCommandsEnabled === true);
  if (!commandsOn) return { enabled: false, reason: "commands" };
  const toggles = metadata.roleplayCommandToggles;
  const on = !!toggles && typeof toggles === "object" && !Array.isArray(toggles) && toggles.whisper === true;
  return on ? { enabled: true, reason: null } : { enabled: false, reason: "toggle" };
}

/**
 * Whether card recipients get whisper tags: routing "whisper" (Auto), Whisper available in the chat, and not a
 * Merged group. groupMode is null for a single-character chat. Returns { whisper, reason }, reason being why not.
 */
function resolveRouting(routing, availability, groupMode) {
  if (routing !== "whisper") return { whisper: false, reason: "override" };
  if (!availability || !availability.enabled) return { whisper: false, reason: availability?.reason || "mode" };
  if (groupMode === "merged") return { whisper: false, reason: "merged" };
  return { whisper: true, reason: null };
}

/** Same key the Engine matches whisper recipients by (shared/src/utils/character-lookup-name.ts). */
function lookupKey(name) {
  return String(name ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

/** The app's /guided target for one card: quoted when the name allows it (slash-commands.ts splitLeadingQuotedTarget). */
function guidedCommand(card) {
  const name = String(card ?? "").replace(/[\r\n]+/g, " ").trim();
  return /["']/.test(name) ? `/guided respond for ${name}` : `/guided respond for "${name}"`;
}

/** Whisper results the Engine saved on a user message (extra.roleplayCommandActivity). */
const WHISPER_ERRORS = {
  "roleplay.commands.errors.whisperRecipient": "no single card in this chat has that name",
  "roleplay.commands.errors.disabled": "Whisper is off in this chat",
  "roleplay.commands.errors.invalidPrivate": "the tag didn't parse",
};
function whisperResults(extra) {
  const activity = Array.isArray(extra?.roleplayCommandActivity) ? extra.roleplayCommandActivity : [];
  const delivered = [];
  const failed = [];
  for (const item of activity) {
    if (item?.command?.type !== "whisper") continue;
    const name = item.command.character || "?";
    if (!item.error && item.whisperRecipient) delivered.push(name);
    else failed.push({ name, reason: WHISPER_ERRORS[item.error] || "not delivered" });
  }
  return { delivered, failed };
}
// ── end payload builder ──────────────────────────────────────────────────────

// ── recipient merge ──────────────────────────────────────────────────────────
// Source rank: the lower one is canonical when two sources name the same person.
const SOURCE_RANK = Object.freeze({ chat: 0, tracker: 1, npc: 2, lore: 3, added: 4 });

function nameTokens(name) {
  const key = lookupKey(cleanField(name));
  return key ? key.split(" ") : [];
}

/** True when the shorter name's tokens are the first tokens of the longer one ("mia" / "mia torres"). Whole tokens only. */
function isTokenPrefix(a, b) {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (!short.length || short.length === long.length) return false;
  return short.every((token, index) => token === long[index]);
}

/**
 * Matcher for the chat's user identity. persona = { ids: [personaId, personaCharacterId], names: [name, convoDisplayName] }.
 * A card is excluded by id or exact name; other sources by id, exact name, or token prefix ("Dalton" / "Dalton Peppers").
 */
function personaMatcher(persona) {
  const ids = new Set((persona && Array.isArray(persona.ids) ? persona.ids : []).filter(Boolean));
  const names = (persona && Array.isArray(persona.names) ? persona.names : []).map(nameTokens).filter((t) => t.length);
  return (item) => {
    if (!item) return false;
    if ((item.cardId && ids.has(item.cardId)) || (item.characterId && ids.has(item.characterId))) return true;
    const tokens = nameTokens(item.name);
    if (!tokens.length) return false;
    const key = tokens.join(" ");
    return names.some((p) => p.join(" ") === key || (!item.cardId && isTokenPrefix(p, tokens)));
  };
}

/**
 * One contact per person. found: [{ name, source, card?, cardId?, characterId? }] from discovery; added: names typed
 * in for this chat; hidden: keys hidden in this chat. Same person = same card id (a tracker entry's characterId counts),
 * same normalized name, or a unique token-prefix match that doesn't join two different cards. The best-ranked source
 * keeps its display name, card and card id. The active persona never appears unless typed in by hand.
 * Returns [{ key, name, keys:Set, sources:Set, card?, cardId?, hidden }], sorted by rank then name.
 */
function mergeRecipients(found, { persona = null, added = [], hidden = [] } = {}) {
  const isPersona = personaMatcher(persona);
  const items = (Array.isArray(found) ? found : [])
    .map((item, index) => ({ ...item, name: cleanField(item && item.name), index }))
    .filter((item) => item.name && nameTokens(item.name).length && item.source in SOURCE_RANK && item.source !== "added")
    .filter((item) => !isPersona(item))
    .sort((a, b) => SOURCE_RANK[a.source] - SOURCE_RANK[b.source] || a.index - b.index);
  // Two cards with the same lookup name can't be whispered to (the Engine needs exactly one match).
  const cardCounts = new Map();
  for (const item of items) if (item.card) cardCounts.set(lookupKey(item.card), (cardCounts.get(lookupKey(item.card)) || 0) + 1);
  for (const item of items) {
    if (item.card && cardCounts.get(lookupKey(item.card)) > 1) {
      delete item.card;
      delete item.cardId;
    }
  }
  const contacts = [];
  const byId = new Map();
  const tokenSets = new Map();
  const absorb = (contact, item, tokens) => {
    contact.sources.add(item.source);
    contact.keys.add(tokens.join(" "));
    tokenSets.get(contact).push(tokens);
    if (item.characterId && !byId.has(item.characterId)) byId.set(item.characterId, contact);
  };
  for (const item of items) {
    const tokens = nameTokens(item.name);
    const key = tokens.join(" ");
    const linkId = item.cardId || item.characterId;
    let target = linkId ? byId.get(linkId) : undefined;
    if (target && item.cardId && target.cardId && target.cardId !== item.cardId) target = undefined;
    if (!target) target = contacts.find((c) => c.keys.has(key) && !(item.cardId && c.cardId && c.cardId !== item.cardId));
    if (!target) {
      const matches = contacts.filter(
        (c) => !(item.cardId && c.cardId) && tokenSets.get(c).some((t) => isTokenPrefix(t, tokens)),
      );
      if (matches.length === 1) target = matches[0];
    }
    if (target) {
      absorb(target, item, tokens);
      continue;
    }
    const contact = { key, name: item.name, keys: new Set([key]), sources: new Set([item.source]) };
    if (item.card) Object.assign(contact, { card: item.card, cardId: item.cardId });
    contacts.push(contact);
    tokenSets.set(contact, [tokens]);
    if (item.cardId) byId.set(item.cardId, contact);
    if (item.characterId && !byId.has(item.characterId)) byId.set(item.characterId, contact);
  }
  for (const raw of Array.isArray(added) ? added : []) {
    const name = cleanField(raw);
    const tokens = nameTokens(name);
    if (!tokens.length) continue;
    const key = tokens.join(" ");
    const existing = contacts.find((c) => c.keys.has(key));
    if (existing) existing.sources.add("added");
    else {
      const contact = { key, name, keys: new Set([key]), sources: new Set(["added"]) };
      contacts.push(contact);
      tokenSets.set(contact, [tokens]);
    }
  }
  const hiddenKeys = new Set(Array.isArray(hidden) ? hidden : []);
  const rank = (c) => Math.min(...[...c.sources].map((source) => SOURCE_RANK[source]));
  return contacts
    .map((c) => ({ ...c, hidden: !c.sources.has("added") && [...c.keys].some((k) => hiddenKeys.has(k)) }))
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

/** Whether a lorebook is tied to this chat or its cards: enabled, its chat scope allows the chat, and it is added to
 *  the chat (metadata.activeLorebookIds), owned by the chat, or linked to one of its cards. Global books and
 *  persona-linked books are left out. */
function lorebookTiedToChat(book, { chatId, characterIds = [], activeLorebookIds = [] } = {}) {
  if (!book || book.enabled === false || !book.id) return false;
  const scope = book.scope && typeof book.scope === "object" ? book.scope : { mode: "all" };
  if (scope.mode === "disabled") return false;
  if (scope.mode === "specific" && !(Array.isArray(scope.chatIds) && scope.chatIds.includes(chatId))) return false;
  const cards = new Set(characterIds);
  if (activeLorebookIds.includes(book.id)) return true;
  if (book.chatId && book.chatId === chatId) return true;
  if (book.characterId && cards.has(book.characterId)) return true;
  return Array.isArray(book.characterIds) && book.characterIds.some((id) => cards.has(id));
}
// ── end recipient merge ──────────────────────────────────────────────────────

const ACTIVE_CHAT_STORAGE_KEY = "marinara-active-chat-id"; // read-only; listed in lib/marinara-host-contract.ts
const POLL_MS = 1500;
const CLOSED_POLL_EVERY = 4; // with the panel closed, only every 4th tick (6 s) does any work
const FETCH_TIMEOUT_MS = 10000;
const DISCOVERY_TTL_MS = 60000;
const CHAT_CHANGE_DEBOUNCE_MS = 400;
const LORE_BOOK_LIMIT = 4;
const LORE_BOOK_MAX_ENTRIES = 400;
const LORE_ENTRY_LIMIT = 80;
const FOUND_LIMIT = 300;
const SEND_WAIT_MS = 2500;
const STORAGE_SAVE_DELAY_MS = 400;
const CONFIRM_TIMEOUT_MS = 10000;
const CONFIRM_POLL_MS = 600;
const RECENT_LIMIT = 10;
const PICKS_LIMIT = 16;
const EXPIRE_DEFAULT_REPLIES = 3;
const EXPIRE_MAX_REPLIES = 50;
const EXPIRE_SCAN_LIMIT = 100;

const SOURCE_LABELS = {
  chat: "Card",
  tracker: "Scene",
  npc: "NPC",
  lore: "Lore",
  added: "Added",
};
const SOURCE_ORDER = ["chat", "tracker", "npc", "lore", "added"];

const QUICK_PICKS = {
  state: ["anger", "fear", "desire", "jealousy", "shame", "trust", "calm", "joy"],
  timeframe: ["last 5 minutes", "last 10 minutes", "last hour", "today"],
};
const PICK_KEYS = ["action", "state", "target", "timeframe", "proposition", "thought"];
const EMPTY_FIELDS = () => ({ action: "", state: "", target: "", timeframe: "", proposition: "", thought: "" });
/** Fields each command type uses. Basic and Belief may have more than one row. */
const TYPE_FIELDS = Object.freeze({
  basic: ["action"],
  emotion: ["state", "target"],
  memory: ["timeframe"],
  belief: ["proposition"],
  thought: ["thought"],
});
const MULTI_TYPES = new Set(["basic", "belief", "thought"]);
const MAX_ROWS_PER_TYPE = 5;
const FIELD_META = Object.freeze({
  action: { label: "Action", placeholder: "stand up and turn around three times" },
  state: { label: "Emotion", placeholder: "anger" },
  target: { label: "Target (optional)", placeholder: "boss", optional: true },
  timeframe: { label: "Timeframe", placeholder: "last 10 minutes" },
  proposition: { label: "Belief", placeholder: "you are extremely attracted to me" },
  thought: { label: "Thought", placeholder: "I left the stove on" },
});
let rowSeq = 0;
const newRowId = () => `r${++rowSeq}`;
const emptyFieldsFor = (type) => Object.fromEntries((TYPE_FIELDS[type] || []).map((k) => [k, ""]));
const defaultRows = () => COMMAND_TYPES.map((t) => ({ id: newRowId(), type: t.id, on: false, fields: emptyFieldsFor(t.id) }));

const isTouch = () => {
  try {
    return window.matchMedia("(pointer: coarse)").matches;
  } catch {
    return false;
  }
};

// ── small DOM helpers (text only; no user data goes through innerHTML) ──────
function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2), value);
    else if (value === true) node.setAttribute(key, "");
    else node.setAttribute(key, String(value));
  }
  for (const child of [].concat(children)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

const SVG_NS = "http://www.w3.org/2000/svg";
const ICONS = {
  // Lucide-style 24×24 strokes, drawn inline so nothing is fetched.
  message: [["path", { d: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" }]],
  send: [
    ["path", { d: "m22 2-7 20-4-9-9-4Z" }],
    ["path", { d: "M22 2 11 13" }],
  ],
  plus: [
    ["path", { d: "M12 5v14" }],
    ["path", { d: "M5 12h14" }],
  ],
  x: [
    ["path", { d: "M18 6 6 18" }],
    ["path", { d: "m6 6 12 12" }],
  ],
  refresh: [
    ["path", { d: "M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" }],
    ["path", { d: "M21 3v5h-5" }],
    ["path", { d: "M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" }],
    ["path", { d: "M8 16H3v5" }],
  ],
  layers: [
    ["path", { d: "m12 2 10 5-10 5L2 7Z" }],
    ["path", { d: "m2 17 10 5 10-5" }],
    ["path", { d: "m2 12 10 5 10-5" }],
  ],
  pencil: [["path", { d: "M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" }]],
  check: [["path", { d: "M20 6 9 17l-5-5" }]],
  up: [["path", { d: "m18 15-6-6-6 6" }]],
  down: [["path", { d: "m6 9 6 6 6-6" }]],
  sliders: [
    ["path", { d: "M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1" }],
    ["path", { d: "M15 4v4M9 10v4M17 16v4" }],
  ],
};

function icon(name, size = 16, extraClass = "") {
  const svg = document.createElementNS(SVG_NS, "svg");
  for (const [key, value] of Object.entries({
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": 2,
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
    class: `cx-icon ${extraClass}`.trim(),
  })) {
    svg.setAttribute(key, String(value));
  }
  for (const [tag, attrs] of ICONS[name] || []) {
    const part = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attrs)) part.setAttribute(key, value);
    svg.append(part);
  }
  return svg;
}

// ── Marinara page access (same-origin requests through marinara.fetch) ──────
// One GET per path at a time, each cut off after FETCH_TIMEOUT_MS so a slow server can't pile requests up.
const inflightJson = new Map();
function getJson(path) {
  const pending = inflightJson.get(path);
  if (pending) return pending;
  const controller = new AbortController();
  const timer = marinara.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  const request = marinara
    .fetch(`/api${path}`, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      credentials: "same-origin",
      signal: controller.signal,
    })
    .then((response) => {
      if (!response.ok) throw new Error(`${path} → ${response.status}`);
      return response.json();
    })
    .finally(() => {
      marinara.clearTimeout(timer);
      inflightJson.delete(path);
    });
  inflightJson.set(path, request);
  return request;
}

async function sendJson(method, path, body) {
  const controller = new AbortController();
  const timer = marinara.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await marinara.fetch(`/api${path}`, {
      method,
      headers: { "Content-Type": "application/json", Accept: "application/json", "x-marinara-csrf": "1" },
      credentials: "same-origin",
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`${method} ${path} → ${response.status}`);
    return await response.json().catch(() => null);
  } finally {
    marinara.clearTimeout(timer);
  }
}

const yieldToPage = () => new Promise((resolve) => marinara.setTimeout(resolve, 0));
const sleep = (ms) => new Promise((resolve) => marinara.setTimeout(resolve, ms));

// NPC entry names per lorebook, kept until the book's updatedAt or entryCount changes.
const loreNameCache = new Map();
async function loreNames(book) {
  const stamp = `${book.updatedAt ?? ""}|${book.entryCount ?? ""}`;
  const cached = loreNameCache.get(book.id);
  if (cached && cached.stamp === stamp) return cached.names;
  const entries = await getJson(`/lorebooks/${encodeURIComponent(book.id)}/entries`);
  const names = [];
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (names.length >= LORE_ENTRY_LIMIT) break;
    if (entry && entry.enabled !== false && typeof entry.name === "string") names.push(entry.name);
  }
  loreNameCache.set(book.id, { stamp, names });
  return names;
}

function parseMaybeJson(value, fallback) {
  if (typeof value !== "string") return value ?? fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function visibleComposers() {
  return [...document.querySelectorAll("textarea[data-chat-composer]")].filter(
    (node) => node.isConnected && node.offsetParent !== null && !node.disabled,
  );
}

/** Composer for the chat on screen: the one whose data-chat-id matches, else the first visible one. */
function findComposer(chatId) {
  const composers = visibleComposers();
  return composers.find((node) => chatId && node.dataset.chatId === chatId) || composers[0] || null;
}

/** Active chat ID: composer attribute, then the host store (when an agent package exposed it), then the Engine's own key. */
function readActiveChatId() {
  const composer = visibleComposers().find((node) => node.dataset.chatId);
  if (composer) return composer.dataset.chatId;
  try {
    const hostChat = globalThis.__MARINARA_HOST__?.stores?.chat?.getState?.();
    if (hostChat && typeof hostChat.activeChatId === "string" && hostChat.activeChatId) return hostChat.activeChatId;
  } catch {
    /* host namespace is optional */
  }
  try {
    return window.localStorage.getItem(ACTIVE_CHAT_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

/** The card's own name, exactly as the Engine's whisper roster reads it (data.name). */
function cardName(record) {
  const data = parseMaybeJson(record?.data, {}) || {};
  return typeof data.name === "string" ? data.name : "";
}

/** Names and ids of the chat's user identity (chat.personaId persona, or the personaCharacterId card). */
async function readPersona(chat) {
  const ids = [chat?.personaId, chat?.personaCharacterId].filter((id) => typeof id === "string" && id);
  const names = [];
  const reads = [];
  if (typeof chat?.personaId === "string" && chat.personaId) {
    reads.push(
      getJson(`/characters/personas/${encodeURIComponent(chat.personaId)}`)
        .then((persona) => names.push(persona?.name, persona?.convoDisplayName))
        .catch((error) => marinara.log.debug("persona read failed", error)),
    );
  }
  if (typeof chat?.personaCharacterId === "string" && chat.personaCharacterId) {
    reads.push(
      getJson(`/characters/${encodeURIComponent(chat.personaCharacterId)}`)
        .then((record) => {
          const data = parseMaybeJson(record?.data, {}) || {};
          names.push(data.name, data.extensions?.convoDisplayName);
        })
        .catch((error) => marinara.log.debug("persona card read failed", error)),
    );
  }
  await Promise.all(reads);
  return { ids, names: names.filter((name) => typeof name === "string" && name.trim()) };
}

/** GET /api/chats/:id. The route returns characterIds and metadata already parsed (chats.routes.ts normalizeChatForResponse). */
async function readChat(chatId) {
  const chat = await getJson(`/chats/${encodeURIComponent(chatId)}`);
  if (!chat || typeof chat !== "object") return null;
  return {
    ...chat,
    characterIds: Array.isArray(chat.characterIds) ? chat.characterIds : [],
    metadata: chat.metadata && typeof chat.metadata === "object" ? chat.metadata : {},
  };
}

/** Names tied to this chat, tagged by source. Each source fails on its own without blocking the rest. */
async function discoverRecipients(chatId) {
  const found = [];
  const notes = [];
  const add = (name, source, extra = {}) => {
    const clean = cleanField(name);
    if (clean) found.push({ name: clean, source, ...extra });
  };
  if (!chatId) return { found, notes: ["Open a chat to load contacts."], chat: null, persona: null };

  let chat = null;
  try {
    chat = await readChat(chatId);
  } catch (error) {
    notes.push("Chat details unavailable.");
    marinara.log.warn("chat read failed", error);
  }
  const metadata = chat?.metadata || {};
  const characterIds = chat?.characterIds || [];

  let persona = { ids: [], names: [] };
  const tasks = [
    readPersona(chat).then((value) => {
      persona = value;
    }),
  ];
  // 1. Characters in the chat (cards).
  for (const id of characterIds) {
    tasks.push(
      getJson(`/characters/${encodeURIComponent(id)}`)
        .then((record) => {
          const name = cardName(record);
          if (name) add(name, "chat", { card: name, cardId: id });
        })
        .catch((error) => marinara.log.debug("character read failed", id, error)),
    );
  }
  // 2. Characters present in the scene (Character Tracker / game state).
  tasks.push(
    getJson(`/chats/${encodeURIComponent(chatId)}/game-state`)
      .then((state) => {
        const present = parseMaybeJson(state?.presentCharacters, []);
        for (const person of Array.isArray(present) ? present : []) {
          const characterId = typeof person?.characterId === "string" && person.characterId ? person.characterId : undefined;
          add(person?.name, "tracker", characterId ? { characterId } : {});
        }
      })
      .catch((error) => marinara.log.debug("game-state read failed", error)),
  );
  // 3. Game Mode NPCs kept in this chat's metadata.
  for (const npc of Array.isArray(metadata.gameNpcs) ? metadata.gameNpcs : []) add(npc?.name, "npc");
  // 4. Entries of NPC-category lorebooks tied to this chat or its cards: a few books, one at a time, large ones skipped.
  tasks.push(
    getJson(`/lorebooks?category=npc`)
      .then(async (books) => {
        const context = {
          chatId,
          characterIds,
          activeLorebookIds: Array.isArray(metadata.activeLorebookIds) ? metadata.activeLorebookIds : [],
        };
        const tied = (Array.isArray(books) ? books : []).filter((book) => lorebookTiedToChat(book, context));
        let read = 0;
        for (const book of tied) {
          if (read >= LORE_BOOK_LIMIT) break;
          if (Number(book.entryCount) > LORE_BOOK_MAX_ENTRIES) {
            notes.push(`Skipped NPC book "${cleanField(book.name)}" (${book.entryCount} entries). Add names from it by hand.`);
            continue;
          }
          read += 1;
          try {
            for (const name of await loreNames(book)) add(name, "lore");
          } catch (error) {
            marinara.log.debug("lorebook entries read failed", book.id, error);
          }
          await yieldToPage();
        }
      })
      .catch((error) => marinara.log.debug("lorebook list read failed", error)),
  );
  await Promise.all(tasks);
  return { found: found.slice(0, FOUND_LIMIT), notes, persona, chat };
}

// ── messages (delivery check and expiry) ─────────────────────────────────────
async function recentMessages(chatId, limit) {
  const list = await getJson(`/chats/${encodeURIComponent(chatId)}/messages?limit=${limit}`);
  return Array.isArray(list) ? list : Array.isArray(list?.messages) ? list.messages : [];
}

async function latestMessageId(chatId) {
  try {
    const list = await recentMessages(chatId, 1);
    return list.length ? list[list.length - 1].id : null;
  } catch {
    return null;
  }
}

const unquote = (text) => String(text ?? "").replace(/["'\u2018\u2019\u201c\u201d]/g, "");

/** Whether a saved user message is the one just sent: same whisper tags, or the open lines / visible text in its body. */
function isSentMessage(message, { whispers, openLines, visible }) {
  if (!message || message.role !== "user") return false;
  const extra = parseMaybeJson(message.extra, {}) || {};
  const raws = new Set(
    (Array.isArray(extra.roleplayCommandActivity) ? extra.roleplayCommandActivity : []).map((item) => unquote(item?.raw)),
  );
  // The composer may restyle quotes (Quote format setting), so compare with quotes stripped.
  if (whispers.length && whispers.every((line) => raws.has(unquote(line)))) return true;
  const body = unquote(message.content);
  if (openLines.length) return openLines.every((line) => body.includes(unquote(line)));
  return !whispers.length && !!visible && body.includes(unquote(visible));
}

/** Polls the chat's newest messages for the one just sent, after `afterId`. Resolves to the message or null. */
async function findSentMessage(chatId, afterId, expected, timeoutMs = CONFIRM_TIMEOUT_MS) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const list = await recentMessages(chatId, 8);
      const from = afterId ? list.findIndex((message) => message.id === afterId) + 1 : 0;
      const match = list.slice(from).find((message) => isSentMessage(message, expected));
      if (match) return match;
    } catch (error) {
      marinara.log.debug("message check failed", error);
      return null;
    }
    await sleep(CONFIRM_POLL_MS);
  }
  return null;
}

// ── composer fill and send (the app's own composer and send button) ────────
function setComposerValue(composer, value) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  if (setter) setter.call(composer, value);
  else composer.value = value;
  // Same idiom the app uses for its own composer edits (CyoaChoices.tsx, ChatArea.tsx).
  composer.dispatchEvent(new Event("input", { bubbles: true }));
}

/** The composer's send button: the app's stable mari-chat-send-btn class (ChatInput.tsx), else the send icon. */
function findSendButton(composer) {
  let scope = composer.parentElement;
  for (let depth = 0; scope && depth < 8; depth += 1, scope = scope.parentElement) {
    const stable = scope.querySelector("button.mari-chat-send-btn");
    if (stable) return stable;
    const buttons = [...scope.querySelectorAll("button")].filter((button) => button.querySelector("svg.lucide-send"));
    if (buttons.length) return buttons[buttons.length - 1];
  }
  return null;
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));

async function waitForEnabledSend(composer) {
  const started = Date.now();
  while (Date.now() - started < SEND_WAIT_MS) {
    await nextFrame();
    const button = findSendButton(composer);
    if (button && !button.disabled && button.isConnected) return button;
    await sleep(60);
  }
  return null;
}

/**
 * Puts text into the composer (after any draft already there, or after `prefix` when given) and optionally presses
 * the app's send button. `replace` refuses to run over a draft the user typed.
 */
async function deliver(text, { send, prefix = "", replace = false }) {
  const chatId = readActiveChatId();
  const composer = findComposer(chatId);
  if (!composer) return { ok: false, message: "No chat composer on screen." };
  const existing = composer.value.replace(/\s+$/, "");
  if (replace && existing) return { ok: false, message: "The chat box has a draft in it." };
  const body = existing && !replace ? `${existing}\n${text}` : text;
  setComposerValue(composer, `${prefix}${body}`);
  if (!send) {
    composer.focus();
    composer.setSelectionRange(composer.value.length, composer.value.length);
    return { ok: true, message: "In the composer." };
  }
  const button = await waitForEnabledSend(composer);
  if (!button) return { ok: false, message: "Left in the composer: send isn't available right now." };
  button.click();
  return { ok: true, message: "Sent." };
}

// ── state ───────────────────────────────────────────────────────────────────
const saved = await marinara.storage.get().catch(() => ({}));
const objectOr = (value, fallback) => (value && typeof value === "object" && !Array.isArray(value) ? value : fallback);
const savedExpire = objectOr(saved?.expire, {});
const savedPicks = objectOr(saved?.picks, {});
const state = {
  open: false,
  chatId: null,
  loading: false,
  notes: [],
  found: [], // raw discovery results for the open chat
  persona: null, // { ids, names } of the chat's user identity
  contacts: [], // { key, name, keys:Set, sources:Set, card?, cardId?, hidden }
  selected: new Set(), // keys
  showHidden: false,
  showSettings: false,
  addedByChat: objectOr(saved?.addedByChat, {}),
  hiddenByChat: objectOr(saved?.hiddenByChat, {}),
  routingByChat: objectOr(saved?.routingByChat, {}),
  rows: defaultRows(), // one row per type by default; Basic and Belief can add more
  whisper: { enabled: false, reason: "mode" },
  groupMode: null, // "merged" | "individual" | null (single character)
  visibleText: "",
  visiblePosition: saved?.visiblePosition === "after" ? "after" : "before",
  status: { text: "", tone: "" },
  busy: false,
  recent: Array.isArray(saved?.recent) ? saved.recent.filter((spec) => spec && COMMAND_TYPES.some((t) => t.id === spec.type)) : [],
  picks: Object.fromEntries(
    PICK_KEYS.map((key) => [key, Array.isArray(savedPicks[key]) ? savedPicks[key].filter((v) => typeof v === "string") : []]),
  ),
  expire: {
    enabled: savedExpire.enabled === true,
    replies:
      Number.isInteger(savedExpire.replies) && savedExpire.replies >= 1
        ? Math.min(savedExpire.replies, EXPIRE_MAX_REPLIES)
        : EXPIRE_DEFAULT_REPLIES,
  },
  expiring: Array.isArray(saved?.expiring) ? saved.expiring.filter((item) => item && item.chatId && item.messageId) : [],
};

let saveTimer = null;
function persist() {
  if (saveTimer) marinara.clearTimeout(saveTimer);
  saveTimer = marinara.setTimeout(() => {
    saveTimer = null;
    marinara.storage
      .patch({
        addedByChat: state.addedByChat,
        hiddenByChat: state.hiddenByChat,
        routingByChat: state.routingByChat,
        visiblePosition: state.visiblePosition,
        recent: state.recent,
        picks: state.picks,
        expire: state.expire,
        expiring: state.expiring,
        launcher: state.launcher,
      })
      .catch((error) => marinara.log.warn("storage save failed", error));
  }, STORAGE_SAVE_DELAY_MS);
}

const contactKey = (name) => nameTokens(name).join(" ");
const selectedContacts = () => state.contacts.filter((contact) => !contact.hidden && state.selected.has(contact.key));
const selectedNames = () => selectedContacts().map((contact) => contact.name);
const selectedRecipients = () =>
  selectedContacts().map((contact) =>
    contact.card ? { name: contact.name, card: contact.card, cardId: contact.cardId } : { name: contact.name },
  );
const ROUTING_VALUES = ["whisper", "prefix"];
const currentRouting = () => {
  const value = state.chatId ? state.routingByChat[state.chatId] : undefined;
  return ROUTING_VALUES.includes(value) ? value : ROUTING;
};
const routingDecision = () => resolveRouting(currentRouting(), state.whisper, state.groupMode);
const whisperRouting = () => routingDecision().whisper;
const buildOptions = () => ({ whisper: whisperRouting() });

const rowSpec = (row) => ({ type: row.type, ...row.fields });
/** True when the row has something typed (enough to auto-select it). */
function rowHasInput(row) {
  if (row.type === "basic") return !!cleanField(row.fields.action);
  if (row.type === "emotion") return !!cleanField(row.fields.state) || !!cleanField(row.fields.target);
  if (row.type === "memory") return !!cleanField(row.fields.timeframe);
  if (row.type === "belief") return !!cleanField(row.fields.proposition);
  return !!cleanField(row.fields.thought);
}
function rowComplete(row) {
  if (!row.on) return false;
  return !buildPayloadBody(rowSpec(row)).error;
}
function rowError(row) {
  if (!row.on || !rowHasInput(row)) return null;
  return buildPayloadBody(rowSpec(row)).error || null;
}
/** Selected, complete rows in fixed order: Basic, Emotion, Memory, Belief, Thought (extras keep their place within a type). */
function selectedRows() {
  return state.rows.filter((row) => rowComplete(row));
}
function outgoingItems() {
  const recipients = selectedRecipients();
  return selectedRows().map((row) => ({ spec: rowSpec(row), recipients }));
}
function outgoingLines() {
  return outgoingItems().flatMap((item) => buildPayloadLines(item.spec, item.recipients, buildOptions()).lines);
}
/** Whisper mode: card recipients that get a whisper in this message (unique by card name). */
function whisperedCards() {
  if (!whisperRouting()) return [];
  const byCard = new Map();
  for (const item of outgoingItems()) for (const r of item.recipients) if (r.card) byCard.set(lookupKey(r.card), r);
  return [...byCard.values()];
}
const outgoingMessage = () =>
  composeMessage({
    visibleText: state.visibleText,
    visiblePosition: state.visiblePosition,
    lines: outgoingLines(),
  });
const whisperOverflow = () => countWhispers(outgoingLines()) > MAX_WHISPERS_PER_MESSAGE;
const composeErrors = () => state.rows.map((row) => rowError(row)).filter(Boolean);

function mergeContacts() {
  state.contacts = mergeRecipients(state.found, {
    persona: state.persona,
    added: state.addedByChat[state.chatId] || [],
    hidden: state.hiddenByChat[state.chatId] || [],
  });
  const live = new Set(state.contacts.filter((contact) => !contact.hidden).map((contact) => contact.key));
  for (const key of [...state.selected]) if (!live.has(key)) state.selected.delete(key);
}

// ── UI ──────────────────────────────────────────────────────────────────────
const refs = {};

function setStatus(text, tone = "") {
  state.status = { text, tone };
  if (refs.status) {
    refs.status.textContent = text;
    refs.status.dataset.tone = tone;
  }
}

function setAlert(on, title = "") {
  if (!refs.launcher) return;
  refs.launcher.dataset.alert = on ? "true" : "false";
  refs.launcher.title = on && title ? `Command-X: ${title}` : "Command-X (Alt+Shift+X)";
}

function buildShell() {
  refs.root = el("section", {
    class: "cx-root",
    role: "dialog",
    "aria-label": "Command-X",
    "data-open": "false",
    hidden: true,
  });
  refs.settingsBtn = el(
    "button",
    {
      type: "button",
      class: "cx-iconbtn",
      title: "Settings",
      "aria-label": "Settings",
      "aria-expanded": "false",
      onclick: () => {
        state.showSettings = !state.showSettings;
        renderSettings();
      },
    },
    [icon("sliders", 15)],
  );
  const appBar = el("header", { class: "cx-appbar" }, [
    el("div", { class: "cx-appbar-title" }, [el("strong", { text: "Command-X" })]),
    refs.settingsBtn,
    el(
      "button",
      { type: "button", class: "cx-iconbtn", title: "Reload contacts", "aria-label": "Reload contacts", onclick: () => void refreshContacts(true) },
      [icon("refresh", 15)],
    ),
    el("button", { type: "button", class: "cx-iconbtn", title: "Close", "aria-label": "Close", onclick: () => setOpen(false) }, [
      icon("x", 16),
    ]),
  ]);

  // Settings: expiring commands, off by default.
  refs.expireToggle = el("input", {
    type: "checkbox",
    class: "cx-checkbox",
    "aria-label": "Expire sent commands",
    onchange: (event) => {
      state.expire = { ...state.expire, enabled: event.target.checked };
      persist();
      renderSettings();
    },
  });
  refs.expireReplies = el("input", {
    type: "number",
    class: "cx-input cx-input-num",
    min: "1",
    max: String(EXPIRE_MAX_REPLIES),
    inputmode: "numeric",
    enterkeyhint: "done",
    "aria-label": "Replies before a sent command expires",
    onchange: (event) => {
      const n = Math.round(Number(event.target.value));
      const replies = Number.isFinite(n) ? Math.min(Math.max(n, 1), EXPIRE_MAX_REPLIES) : EXPIRE_DEFAULT_REPLIES;
      state.expire = { ...state.expire, replies };
      event.target.value = String(replies);
      persist();
    },
  });
  refs.pinToggle = el("input", {
    type: "checkbox",
    class: "cx-checkbox",
    "aria-label": "Pin to top bar",
    onchange: (event) => setLauncherPinned(event.target.checked),
  });
  refs.settings = el("div", { class: "cx-section cx-settings", hidden: true }, [
    el("label", { class: "cx-setting-row" }, [refs.expireToggle, el("span", { text: "Expire sent commands" })]),
    el("label", { class: "cx-setting-row" }, [
      el("span", { class: "cx-muted", text: "after" }),
      refs.expireReplies,
      el("span", { class: "cx-muted", text: "replies" }),
    ]),
    el("p", {
      class: "cx-muted cx-setting-help",
      text: "Hides each message Command-X sent from the AI once that many replies follow it, so its whispers and payload lines stop being re-read. The message stays on screen.",
    }),
    el("label", { class: "cx-setting-row cx-setting-divider" }, [refs.pinToggle, el("span", { text: "Pin to top bar" })]),
    el("p", {
      class: "cx-muted cx-setting-help",
      text: "Off: the button floats; drag it anywhere. On: it sits in the top bar, and floats only when the top bar isn't on screen.",
    }),
    el("div", { class: "cx-setting-row" }, [
      el("button", { type: "button", class: "cx-btn cx-btn-ghost", "data-action": "reset-launcher", onclick: () => resetLauncherPosition() }, [
        "Reset launcher position",
      ]),
    ]),
  ]);

  // To: row + contact list
  refs.toChips = el("div", { class: "cx-to-chips" });
  refs.contacts = el("div", { class: "cx-contacts", role: "listbox", "aria-multiselectable": "true", "aria-label": "Recipients" });
  refs.addInput = el("input", {
    class: "cx-input",
    type: "text",
    placeholder: "Add a name",
    enterkeyhint: "done",
    autocomplete: "off",
    "aria-label": "Add a recipient name",
    onkeydown: (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        addManualName();
      }
    },
  });
  refs.notice = el("div", { class: "cx-notice", role: "note", hidden: true });
  refs.routingButtons = new Map();
  const routingRow = el("div", { class: "cx-routing" }, [
    el("span", { class: "cx-muted", text: "Delivery" }),
    el(
      "div",
      { class: "cx-segment cx-segment-2", role: "radiogroup", "aria-label": "Delivery" },
      [
        ["whisper", "Auto", "Whisper to cards when the chat allows it, open line otherwise"],
        ["prefix", "Open line only", "Every recipient gets the {{to=}} line"],
      ].map(([id, label, title]) => {
        const button = el("button", {
          type: "button",
          class: "cx-segment-btn",
          role: "radio",
          "data-routing": id,
          title,
          text: label,
          onclick: () => setRouting(id),
        });
        refs.routingButtons.set(id, button);
        return button;
      }),
    ),
  ]);
  refs.hiddenToggle = el("button", {
    type: "button",
    class: "cx-hidden-toggle",
    hidden: true,
    onclick: () => {
      state.showHidden = !state.showHidden;
      renderContacts();
    },
  });
  const contactsSection = el("div", { class: "cx-section cx-section-contacts" }, [
    el("div", { class: "cx-to-row" }, [el("span", { class: "cx-to-label", text: "To:" }), refs.toChips]),
    routingRow,
    refs.notice,
    refs.contacts,
    refs.hiddenToggle,
    el("div", { class: "cx-add-row" }, [
      refs.addInput,
      el("button", { type: "button", class: "cx-btn cx-btn-ghost", onclick: addManualName, "aria-label": "Add name" }, [icon("plus", 14), "Add"]),
    ]),
  ]);

  // One row per command type (Basic, Emotion, Memory, Belief); typing selects the row.
  refs.rows = el("div", { class: "cx-rows", role: "group", "aria-label": "Commands" });
  refs.recent = el("div", { class: "cx-recent", hidden: true });

  // Thread: the exact message, one bubble per line, in send order.
  refs.thread = el("div", { class: "cx-thread", "aria-live": "polite", "aria-label": "Exact message" });

  refs.visibleInput = el("textarea", {
    class: "cx-input cx-textarea",
    rows: 2,
    placeholder: "Visible message (optional)",
    "aria-label": "Visible message sent with the payloads",
    oninput: (event) => {
      state.visibleText = event.target.value;
      renderPreview();
    },
  });
  refs.visiblePos = el("button", {
    type: "button",
    class: "cx-chip",
    title: "Where the visible message goes",
    onclick: () => {
      state.visiblePosition = state.visiblePosition === "before" ? "after" : "before";
      persist();
      renderVisiblePos();
      renderPreview();
    },
  });
  const visibleSection = el("div", { class: "cx-section cx-visible" }, [
    refs.visibleInput,
    el("div", { class: "cx-visible-meta" }, [el("span", { class: "cx-muted", text: "Visible text goes" }), refs.visiblePos]),
  ]);

  refs.fillBtn = el("button", { type: "button", class: "cx-btn cx-btn-ghost", onclick: () => void submit(false), title: "Put it in the chat box without sending" }, [
    icon("pencil", 14),
    "Fill",
  ]);
  refs.sendBtn = el("button", { type: "button", class: "cx-btn cx-btn-primary", onclick: () => void submit(true) }, [icon("send", 14), "Send"]);
  refs.status = el("div", { class: "cx-status", role: "status" });
  const actionBar = el("footer", { class: "cx-actions" }, [
    el("div", { class: "cx-actions-row cx-actions-2" }, [refs.fillBtn, refs.sendBtn]),
    refs.status,
  ]);

  const body = el("div", { class: "cx-body" }, [
    refs.settings,
    contactsSection,
    el("div", { class: "cx-section cx-section-compose" }, [refs.rows, refs.recent]),
    visibleSection,
    refs.thread,
  ]);
  refs.root.append(el("div", { class: "cx-phone" }, [appBar, body, actionBar]));
  document.body.append(refs.root);
}

/** Enter moves to the next field across every row; Ctrl/Cmd+Enter sends. */
function onFieldKeyDown(event) {
  if (event.key !== "Enter") return;
  event.preventDefault();
  if (event.ctrlKey || event.metaKey) {
    void submit(true);
    return;
  }
  const inputs = [...refs.rows.querySelectorAll("input.cx-input")];
  const index = inputs.indexOf(event.target);
  if (index >= 0 && index < inputs.length - 1) {
    inputs[index + 1].focus();
    scrollRowIntoView(inputs[index + 1]);
  } else event.target.blur();
}

function scrollRowIntoView(node) {
  const row = node?.closest?.(".cx-row");
  if (!row || typeof row.scrollIntoView !== "function") return;
  // Keep the row above the phone keyboard (Marinara uses interactive-widget=resizes-content).
  try {
    row.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" });
  } catch {
    /* jsdom and some WebViews have no layout */
  }
}

function setRowField(rowId, key, value) {
  const row = state.rows.find((item) => item.id === rowId);
  if (!row) return;
  row.fields = { ...row.fields, [key]: value };
  const filled = rowHasInput(row);
  if (filled && !row.on) row.on = true;
  if (!filled && row.on) row.on = false;
  // Keep focus: update the row's chrome in place instead of rebuilding every keystroke.
  const node = refs.rows.querySelector(`[data-row="${CSS.escape(rowId)}"]`);
  if (node) {
    node.dataset.on = row.on ? "true" : "false";
    const box = node.querySelector('input[type="checkbox"]');
    if (box) box.checked = row.on;
    const err = rowError(row);
    node.dataset.error = err ? "true" : "false";
    let errNode = node.querySelector(".cx-row-error");
    if (err) {
      if (!errNode) {
        errNode = el("div", { class: "cx-row-error" });
        node.append(errNode);
      }
      errNode.textContent = err;
    } else errNode?.remove();
  }
  renderPreview();
}

function toggleRow(rowId, on) {
  const row = state.rows.find((item) => item.id === rowId);
  if (!row) return;
  row.on = on;
  renderRows();
  renderPreview();
}

function addRow(type) {
  if (!MULTI_TYPES.has(type)) return;
  if (state.rows.filter((row) => row.type === type).length >= MAX_ROWS_PER_TYPE) return;
  const at = state.rows.map((row) => row.type).lastIndexOf(type);
  const row = { id: newRowId(), type, on: false, fields: emptyFieldsFor(type) };
  state.rows.splice(at + 1, 0, row);
  renderRows();
  renderPreview();
  refs.rows.querySelector(`[data-row="${CSS.escape(row.id)}"] input.cx-input`)?.focus();
}

function removeRow(rowId) {
  const row = state.rows.find((item) => item.id === rowId);
  if (!row || !MULTI_TYPES.has(row.type)) return;
  if (state.rows.filter((item) => item.type === row.type).length <= 1) return;
  state.rows = state.rows.filter((item) => item.id !== rowId);
  renderRows();
  renderPreview();
}

function fieldInput(row, key) {
  const meta = FIELD_META[key];
  const input = el("input", {
    class: "cx-input",
    type: "text",
    placeholder: meta.placeholder,
    autocomplete: "off",
    "aria-label": `${COMMAND_TYPES.find((t) => t.id === row.type)?.label || row.type}: ${meta.label}`,
    "data-field": key,
    "data-row": row.id,
    oninput: (event) => setRowField(row.id, key, event.target.value),
    onfocus: (event) => scrollRowIntoView(event.target),
    onkeydown: onFieldKeyDown,
  });
  input.value = row.fields[key] || "";
  return input;
}

/** Built-in picks plus ones saved here (each removable), and a Save chip for the field's current text. */
function quickPicks(row, key) {
  const defaults = QUICK_PICKS[key] || [];
  const custom = (state.picks[key] || []).filter((value) => !defaults.includes(value));
  const chip = (value, removable) =>
    el("span", { class: "cx-pick" }, [
      el("button", {
        type: "button",
        class: "cx-chip",
        text: value,
        onclick: () => setRowField(row.id, key, value),
      }),
      removable
        ? el(
            "button",
            {
              type: "button",
              class: "cx-chip-remove",
              title: `Remove "${value}"`,
              "aria-label": `Remove saved pick ${value}`,
              onclick: () => {
                state.picks = { ...state.picks, [key]: (state.picks[key] || []).filter((item) => item !== value) };
                persist();
                renderRows();
              },
            },
            [icon("x", 10)],
          )
        : null,
    ]);
  return el("div", { class: "cx-quick" }, [
    ...defaults.map((value) => chip(value, false)),
    ...custom.map((value) => chip(value, true)),
    el(
      "button",
      {
        type: "button",
        class: "cx-chip cx-chip-save",
        title: "Save the current text as a pick",
        "data-save": key,
        "data-row": row.id,
        onclick: () => savePick(row.id, key),
      },
      [icon("plus", 10), "Save"],
    ),
  ]);
}

function savePick(rowId, key) {
  const row = state.rows.find((item) => item.id === rowId);
  const value = cleanField(row?.fields[key]);
  if (!value) {
    setStatus("Type something to save first.", "error");
    return;
  }
  const list = state.picks[key] || [];
  if ((QUICK_PICKS[key] || []).includes(value) || list.includes(value)) {
    setStatus("Already saved.", "");
    return;
  }
  state.picks = { ...state.picks, [key]: [...list, value].slice(-PICKS_LIMIT) };
  persist();
  renderRows();
  setStatus(`Saved "${value}".`, "ok");
}

function specLabel(spec) {
  const f = (v) => cleanField(v);
  if (spec.type === "basic") return f(spec.action);
  if (spec.type === "emotion") return f(spec.target) ? `${f(spec.state)} → ${f(spec.target)}` : f(spec.state);
  if (spec.type === "memory") return `forget ${f(spec.timeframe)}`;
  if (spec.type === "belief") return `believe ${f(spec.proposition)}`;
  return `think ${f(spec.thought)}`;
}

function applyRecent(spec) {
  const keys = TYPE_FIELDS[spec.type] || [];
  const fields = emptyFieldsFor(spec.type);
  for (const key of keys) if (typeof spec[key] === "string") fields[key] = spec[key];
  // Prefer an empty row of that type; otherwise the first one.
  let row = state.rows.find((item) => item.type === spec.type && !rowHasInput(item));
  if (!row) row = state.rows.find((item) => item.type === spec.type);
  if (!row) return;
  row.fields = fields;
  row.on = rowHasInput(row);
  renderRows();
  renderPreview();
  refs.rows.querySelector(`[data-row="${CSS.escape(row.id)}"] input.cx-input`)?.focus();
}

function renderRecent() {
  refs.recent.hidden = !state.recent.length;
  refs.recent.replaceChildren(
    el("span", { class: "cx-muted", text: "Recent" }),
    ...state.recent.map((spec) =>
      el("button", {
        type: "button",
        class: "cx-chip",
        title: "Use again",
        text: specLabel(spec),
        onclick: () => applyRecent(spec),
      }),
    ),
  );
}

function renderRows() {
  const counts = Object.fromEntries(COMMAND_TYPES.map((t) => [t.id, state.rows.filter((row) => row.type === t.id).length]));
  refs.rows.replaceChildren(
    ...state.rows.map((row) => {
      const type = COMMAND_TYPES.find((t) => t.id === row.type);
      const keys = TYPE_FIELDS[row.type] || [];
      const error = rowError(row);
      const checkbox = el("input", {
        type: "checkbox",
        class: "cx-checkbox",
        "aria-label": `Include ${type?.label || row.type}`,
        checked: row.on || undefined,
        onchange: (event) => toggleRow(row.id, event.target.checked),
      });
      const tools = [];
      if (MULTI_TYPES.has(row.type)) {
        const isLastOfType = state.rows.map((item) => item.type).lastIndexOf(row.type) === state.rows.indexOf(row);
        if (isLastOfType && counts[row.type] < MAX_ROWS_PER_TYPE) {
          tools.push(
            el(
              "button",
              {
                type: "button",
                class: "cx-mini",
                title: `Add another ${type.label}`,
                "aria-label": `Add another ${type.label}`,
                "data-add": row.type,
                onclick: () => addRow(row.type),
              },
              [icon("plus", 14)],
            ),
          );
        }
        if (counts[row.type] > 1) {
          tools.push(
            el(
              "button",
              {
                type: "button",
                class: "cx-mini",
                title: "Remove this row",
                "aria-label": `Remove ${type.label} row`,
                onclick: () => removeRow(row.id),
              },
              [icon("x", 14)],
            ),
          );
        }
      }
      return el(
        "div",
        {
          class: "cx-row",
          "data-row": row.id,
          "data-type": row.type,
          "data-on": row.on ? "true" : "false",
          "data-error": error ? "true" : "false",
        },
        [
          el("label", { class: "cx-row-head" }, [
            checkbox,
            el("span", { class: "cx-row-label", text: type?.label || row.type }),
            ...tools,
          ]),
          el(
            "div",
            { class: "cx-row-fields" },
            keys.map((key) =>
              el("label", { class: "cx-field" }, [
                el("span", { class: "cx-field-label", text: FIELD_META[key].label }),
                fieldInput(row, key),
              ]),
            ),
          ),
          ...keys.filter((key) => (QUICK_PICKS[key] || []).length || (state.picks[key] || []).length).map((key) => quickPicks(row, key)),
          error ? el("div", { class: "cx-row-error", text: error }) : null,
        ],
      );
    }),
  );
  const inputs = [...refs.rows.querySelectorAll("input.cx-input")];
  inputs.forEach((input, index) => input.setAttribute("enterkeyhint", index < inputs.length - 1 ? "next" : "done"));
  renderRecent();
}

function renderVisiblePos() {
  refs.visiblePos.textContent = state.visiblePosition === "before" ? "before payloads" : "after payloads";
}

function renderSettings() {
  refs.settings.hidden = !state.showSettings;
  refs.settingsBtn.setAttribute("aria-expanded", state.showSettings ? "true" : "false");
  refs.expireToggle.checked = state.expire.enabled;
  refs.expireReplies.value = String(state.expire.replies);
  refs.expireReplies.disabled = !state.expire.enabled;
  if (refs.pinToggle && state.launcher) refs.pinToggle.checked = state.launcher.pinned;
}

function contactButton(contact, { cls, title, label, iconName, action }) {
  return el(
    "button",
    {
      type: "button",
      class: cls,
      title,
      "aria-label": `${label} ${contact.name}`,
      onclick: (event) => {
        event.stopPropagation();
        action();
      },
      onkeydown: (event) => event.stopPropagation(),
    },
    [icon(iconName, 14)],
  );
}

function renderContacts() {
  const hiddenCount = state.contacts.filter((contact) => contact.hidden).length;
  const shown = state.contacts.filter((contact) => !contact.hidden || state.showHidden);
  if (state.loading && !state.contacts.length) {
    refs.contacts.replaceChildren(el("div", { class: "cx-empty", text: "Loading contacts…" }));
  } else if (!shown.length) {
    refs.contacts.replaceChildren(
      el("div", {
        class: "cx-empty",
        text: hiddenCount ? "Every name here is hidden." : state.notes[0] || "No names found. Add one below.",
      }),
    );
  } else {
    refs.contacts.replaceChildren(
      ...shown.map((contact) => {
        const selected = !contact.hidden && state.selected.has(contact.key);
        const sources = SOURCE_ORDER.filter((source) => contact.sources.has(source));
        const toggle = () => {
          if (contact.hidden) return;
          if (state.selected.has(contact.key)) state.selected.delete(contact.key);
          else state.selected.add(contact.key);
          renderContacts();
          renderPreview();
          if (!isTouch()) refs.contacts.querySelector(`[data-key="${CSS.escape(contact.key)}"]`)?.focus();
        };
        // The check sits on the left, the hide/remove button alone on the far right, so a tap on the row selects.
        const tool = contact.sources.has("added")
          ? contactButton(contact, { cls: "cx-contact-remove", title: "Remove added name", label: "Remove", iconName: "x", action: () => removeManualName(contact.name) })
          : contact.hidden
            ? contactButton(contact, { cls: "cx-contact-hide", title: "Show in this chat again", label: "Unhide", iconName: "plus", action: () => setHidden(contact, false) })
            : contactButton(contact, { cls: "cx-contact-hide", title: "Hide in this chat", label: "Hide", iconName: "x", action: () => setHidden(contact, true) });
        return el(
          "div",
          {
            class: "cx-contact",
            role: "option",
            tabindex: "0",
            "data-key": contact.key,
            "data-hidden": contact.hidden ? "true" : "false",
            "aria-selected": selected ? "true" : "false",
            "data-selected": selected ? "true" : "false",
            onclick: toggle,
            onkeydown: (event) => {
              if (event.target !== event.currentTarget) return;
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                toggle();
              }
            },
          },
          [
            el("span", { class: "cx-check", "aria-hidden": "true" }, [icon("check", 13)]),
            el("span", { class: "cx-contact-name", text: contact.name }),
            el("span", { class: "cx-contact-tags" }, [
              ...sources.map((source) => el("span", { class: `cx-tag cx-tag-${source}`, text: SOURCE_LABELS[source] })),
              contact.card && !contact.hidden && whisperRouting()
                ? el("span", { class: "cx-tag cx-tag-whisper", title: "Gets a private whisper", text: "Whisper" })
                : null,
            ]),
            tool,
          ],
        );
      }),
    );
  }
  refs.hiddenToggle.hidden = !hiddenCount;
  refs.hiddenToggle.textContent = state.showHidden ? `Hide hidden (${hiddenCount})` : `Show hidden (${hiddenCount})`;
  refs.hiddenToggle.setAttribute("aria-pressed", state.showHidden ? "true" : "false");
  const names = selectedNames();
  refs.toChips.replaceChildren(
    ...(names.length
      ? names.map((name) => el("span", { class: "cx-to-chip", text: name }))
      : [el("span", { class: "cx-muted", text: "nobody (no to= tag)" })]),
  );
}

function lineBubble(line, extraClass = "") {
  const whisper = isWhisperLine(line);
  return el("div", { class: `cx-bubble ${whisper ? "cx-bubble-whisper" : ""} ${extraClass}`.trim(), "data-kind": whisper ? "whisper" : "open" }, [
    currentRouting() === "whisper" ? el("span", { class: "cx-bubble-kind", text: whisper ? "Whisper" : "Open" }) : null,
    el("span", { class: "cx-bubble-text", text: line }),
  ]);
}

function visibleBubble() {
  const text = state.visibleText.trim();
  if (!text) return null;
  return el("div", { class: "cx-bubble-row" }, [
    el("div", { class: "cx-bubble-group" }, [
      el("div", { class: "cx-bubble cx-bubble-visible", "data-kind": "visible" }, [
        el("span", { class: "cx-bubble-kind", text: "Visible" }),
        el("span", { class: "cx-bubble-text", text }),
      ]),
    ]),
  ]);
}

/** The exact message: every bubble's text, top to bottom, joined by newlines, is what Send puts in the chat box. */
function renderThread() {
  const items = outgoingItems();
  const errors = composeErrors();
  const groups = items.map((item) => buildPayloadLines(item.spec, item.recipients, buildOptions()).lines);
  const bubbles = groups.map((lines) =>
    el("div", { class: "cx-bubble-row" }, [el("div", { class: "cx-bubble-group" }, lines.map((line) => lineBubble(line)))]),
  );
  const errorNodes = errors.map((text) =>
    el("div", { class: "cx-bubble-row" }, [el("div", { class: "cx-bubble cx-bubble-draft cx-bubble-invalid", text })]),
  );
  const visible = visibleBubble();
  const payload = [...bubbles, ...errorNodes];
  const children = visible ? (state.visiblePosition === "after" ? [...payload, visible] : [visible, ...payload]) : payload;
  refs.thread.replaceChildren(...(children.length ? children : [el("div", { class: "cx-thread-empty", text: "No payloads yet." })]));
  refs.thread.scrollTop = refs.thread.scrollHeight;
}

function renderNotice() {
  const cards = selectedContacts().filter((contact) => contact.card);
  const decision = routingDecision();
  const parts = [];
  if (cards.length && !decision.whisper && decision.reason !== "override") {
    const names = cards.map((contact) => contact.name).join(", ");
    if (decision.reason === "conversation")
      parts.push(`DM chat: whispers only work in Roleplay chats, so ${names} will get an open {{to=}} line that everyone in this chat can read.`);
    else if (decision.reason === "mode") parts.push(`Whisper works in Roleplay chats only. ${names} will get an open {{to=}} line.`);
    else if (decision.reason === "merged")
      parts.push(
        `Merged group: one prompt writes every reply, so a whisper would reach the whole cast. ${names} will get an open {{to=}} line. Set the group to Individual to whisper.`,
      );
    else parts.push(`Whisper is off in this chat. ${names} will get an open {{to=}} line. Turn it on in Chat Settings → Agents → Commands → Whisper.`);
  }
  const whispers = countWhispers(outgoingLines());
  if (whispers > MAX_WHISPERS_PER_MESSAGE)
    parts.push(`${whispers} whispers: the app reads at most ${MAX_WHISPERS_PER_MESSAGE} per message and drops the rest. Send some now and the rest after.`);
  refs.notice.textContent = parts.join(" ");
  refs.notice.hidden = !parts.length;
}

function renderRouting() {
  const value = currentRouting();
  for (const [id, button] of refs.routingButtons) {
    const active = id === value;
    button.setAttribute("aria-checked", active ? "true" : "false");
    button.dataset.active = active ? "true" : "false";
    button.disabled = !state.chatId;
  }
}

function renderPreview() {
  renderRouting();
  renderNotice();
  renderThread();
  const message = outgoingMessage();
  refs.thread.dataset.empty = message ? "false" : "true";
  const ready = !!message && !state.busy && !whisperOverflow() && !composeErrors().length;
  refs.sendBtn.disabled = !ready;
  refs.fillBtn.disabled = !ready;
}

function renderAll() {
  renderSettings();
  renderContacts();
  renderRows();
  renderVisiblePos();
  renderPreview();
  if (state.status.text) setStatus(state.status.text, state.status.tone);
}

// ── actions ─────────────────────────────────────────────────────────────────
function addManualName() {
  const name = cleanField(refs.addInput.value);
  if (!name || !contactKey(name)) return;
  if (!state.chatId) {
    setStatus("Open a chat first.", "error");
    return;
  }
  const list = state.addedByChat[state.chatId] || [];
  if (!list.some((existing) => contactKey(existing) === contactKey(name))) list.push(name);
  state.addedByChat = { ...state.addedByChat, [state.chatId]: list };
  persist();
  refs.addInput.value = "";
  mergeContacts();
  const contact = state.contacts.find((item) => item.keys.has(contactKey(name)));
  if (contact && !contact.hidden) state.selected.add(contact.key);
  renderContacts();
  renderPreview();
}

function removeManualName(name) {
  if (!state.chatId) return;
  const list = (state.addedByChat[state.chatId] || []).filter((existing) => contactKey(existing) !== contactKey(name));
  state.addedByChat = { ...state.addedByChat, [state.chatId]: list };
  if (!list.length) delete state.addedByChat[state.chatId];
  persist();
  mergeContacts();
  renderContacts();
  renderPreview();
}

/** Hides or shows a found name in this chat only (saved in hiddenByChat). */
function setHidden(contact, hide) {
  if (!state.chatId) return;
  const keys = new Set(state.hiddenByChat[state.chatId] || []);
  if (hide) keys.add(contact.key);
  else for (const key of contact.keys) keys.delete(key);
  const next = { ...state.hiddenByChat, [state.chatId]: [...keys] };
  if (!keys.size) delete next[state.chatId];
  state.hiddenByChat = next;
  if (hide) state.selected.delete(contact.key);
  persist();
  mergeContacts();
  renderContacts();
  renderPreview();
}

function setRouting(value) {
  if (!state.chatId || !ROUTING_VALUES.includes(value)) return;
  state.routingByChat = { ...state.routingByChat, [state.chatId]: value };
  persist();
  renderContacts();
  renderPreview();
}

// ── send ────────────────────────────────────────────────────────────────────
function rememberRecent(items) {
  const key = (spec) => JSON.stringify([spec.type, ...PICK_KEYS.map((k) => cleanField(spec[k]))]);
  const next = [...state.recent];
  for (const { spec } of items) {
    const k = key(spec);
    const at = next.findIndex((existing) => key(existing) === k);
    if (at >= 0) next.splice(at, 1);
    next.unshift({ type: spec.type, ...Object.fromEntries(PICK_KEYS.map((f) => [f, cleanField(spec[f])])) });
  }
  state.recent = next.slice(0, RECENT_LIMIT);
  persist();
}

function clearPanel() {
  state.rows = defaultRows();
  state.visibleText = "";
  refs.visibleInput.value = "";
  renderRows();
}

function trackExpiring(chatId, messageId) {
  if (!state.expire.enabled || !chatId || !messageId) return;
  if (state.expiring.some((item) => item.messageId === messageId)) return;
  state.expiring = [...state.expiring, { chatId, messageId }].slice(-200);
  persist();
}

/** Reports whether the app saved the message and read its whispers (extra.roleplayCommandActivity). */
function reportDelivery(message, expected) {
  if (!message) {
    const text = "Couldn't confirm the message was saved. Check the chat.";
    setStatus(text, "error");
    if (!state.open) setAlert(true, text);
    return;
  }
  const extra = parseMaybeJson(message.extra, {}) || {};
  const { delivered, failed } = whisperResults(extra);
  if (failed.length) {
    const text = `Whisper not delivered: ${failed.map((f) => `${f.name} (${f.reason})`).join("; ")}`;
    setStatus(text, "error");
    if (!state.open) setAlert(true, text);
    return;
  }
  if (expected.whispers.length) setStatus(`Sent. ${delivered.length} whisper${delivered.length === 1 ? "" : "s"} delivered.`, "ok");
  else setStatus("Sent.", "ok");
}

async function submit(send) {
  const errors = composeErrors();
  if (errors.length) {
    setStatus(errors[0], "error");
    return;
  }
  const chatId = readActiveChatId();
  // Re-read the chat right before building, in case Whisper or the group mode changed while the panel was open.
  if (chatId) {
    try {
      const chat = await readChat(chatId);
      if (chat) {
        state.whisper = whisperAvailability(chat);
        state.groupMode = groupModeOf(chat);
      }
      renderContacts();
      renderPreview();
    } catch (error) {
      marinara.log.debug("chat re-read failed", error);
    }
  }
  const message = outgoingMessage();
  if (!message) {
    setStatus("Nothing to send.", "error");
    return;
  }
  if (whisperOverflow()) {
    setStatus(`More than ${MAX_WHISPERS_PER_MESSAGE} whispers. Send some now and the rest after.`, "error");
    return;
  }
  if (state.chatId && chatId && chatId !== state.chatId) {
    setStatus("The chat changed. Check the contacts and try again.", "error");
    void refreshContacts(true);
    return;
  }
  const lines = outgoingLines();
  const expected = {
    whispers: lines.filter((line) => isWhisperLine(line)),
    openLines: lines.filter((line) => !isWhisperLine(line)),
    visible: state.visibleText.trim(),
  };
  const items = outgoingItems();
  const cards = whisperedCards();
  // Individual group, one whispered card: post with /send (no generation), then /guided respond for that card,
  // so only the card that got the whisper answers. Everything else is one normal send.
  const targeted = send && chatId && state.groupMode === "individual" && cards.length === 1;
  state.busy = true;
  renderPreview();
  try {
    const afterId = send && chatId ? await latestMessageId(chatId) : null;
    let result;
    let saved = null;
    if (targeted) {
      result = await deliver(message, { send: true, prefix: "/send " });
      if (result.ok) {
        saved = await findSentMessage(chatId, afterId, expected);
        if (!saved) result = { ok: false, message: "Posted with /send, but it didn't show up in the chat. Check it before asking for a reply." };
        else {
          const guided = await deliver(guidedCommand(cards[0].card), { send: true, replace: true });
          result = guided.ok ? { ok: true, message: `Sent. Asking ${cards[0].card} to reply.` } : { ok: false, message: `Message posted, but the reply request failed: ${guided.message}` };
        }
      }
    } else {
      result = await deliver(message, { send });
    }
    setStatus(result.message, result.ok ? "ok" : "error");
    if (saved || result.ok) {
      rememberRecent(items);
      clearPanel();
    }
    if (result.ok && (send || isTouch())) setOpen(false);
    if (send && chatId && (result.ok || saved)) {
      const confirmed = saved || (await findSentMessage(chatId, afterId, expected));
      if (result.ok) reportDelivery(confirmed, expected);
      if (confirmed) trackExpiring(chatId, confirmed.id);
    }
  } catch (error) {
    marinara.log.error("delivery failed", error);
    setStatus("Couldn't reach the chat box.", "error");
  } finally {
    state.busy = false;
    renderPreview();
  }
}

// ── expiring commands (setting, off by default) ─────────────────────────────
let expiringBusy = false;
/** Hides from the AI each tracked message in this chat once `expire.replies` assistant replies follow it. */
async function processExpiring(chatId) {
  if (!state.expire.enabled || !chatId || expiringBusy) return;
  const mine = state.expiring.filter((item) => item.chatId === chatId);
  if (!mine.length) return;
  expiringBusy = true;
  try {
    const list = await recentMessages(chatId, EXPIRE_SCAN_LIMIT);
    const full = list.length >= EXPIRE_SCAN_LIMIT;
    const due = [];
    const gone = [];
    for (const item of mine) {
      const index = list.findIndex((message) => message.id === item.messageId);
      if (index < 0) {
        // Older than the window when the window is full; deleted otherwise.
        (full ? due : gone).push(item.messageId);
        continue;
      }
      const replies = list.slice(index + 1).filter((message) => message.role === "assistant").length;
      if (replies >= state.expire.replies) due.push(item.messageId);
    }
    if (due.length) await sendJson("PATCH", `/chats/${encodeURIComponent(chatId)}/messages/bulk-hidden`, { messageIds: due, hidden: true });
    const drop = new Set([...due, ...gone]);
    if (drop.size) {
      state.expiring = state.expiring.filter((item) => !drop.has(item.messageId));
      persist();
    }
  } catch (error) {
    marinara.log.debug("expiry check failed", error);
  } finally {
    expiringBusy = false;
  }
}

// Discovery results per chat for DISCOVERY_TTL_MS, and one discovery per chat in flight. Reload contacts skips the cache.
const discoveryCache = new Map();
const discoveryInflight = new Map();
function discoverCached(chatId, force) {
  const cached = discoveryCache.get(chatId);
  if (!force && cached && Date.now() - cached.at < DISCOVERY_TTL_MS) return Promise.resolve(cached.result);
  const pending = discoveryInflight.get(chatId);
  if (pending) return pending;
  const request = discoverRecipients(chatId)
    .then((result) => {
      if (chatId) discoveryCache.set(chatId, { at: Date.now(), result });
      return result;
    })
    .finally(() => discoveryInflight.delete(chatId));
  discoveryInflight.set(chatId, request);
  return request;
}

/** "individual" | "merged" for a group chat, null for one card. */
function groupModeOf(chat) {
  const cardCount = Array.isArray(chat?.characterIds) ? chat.characterIds.length : 0;
  return cardCount > 1 ? (chat?.metadata?.groupChatMode === "individual" ? "individual" : "merged") : null;
}

let refreshToken = 0;
/** Reloads contacts on every open; the discovery cache keeps that cheap, and new names show up once it expires. */
async function refreshContacts(force = false) {
  const chatId = readActiveChatId();
  const token = ++refreshToken;
  if (chatId !== state.chatId) {
    state.selected.clear();
    state.showHidden = false;
  }
  state.chatId = chatId;
  state.loading = true;
  renderContacts();
  try {
    const { found, notes, chat, persona } = await discoverCached(chatId, force);
    if (token !== refreshToken) return;
    state.notes = notes;
    state.found = found;
    state.persona = persona;
    state.whisper = whisperAvailability(chat);
    state.groupMode = groupModeOf(chat);
    mergeContacts();
  } catch (error) {
    marinara.log.warn("contact discovery failed", error);
    if (token === refreshToken) state.notes = ["Contacts unavailable."];
  } finally {
    if (token === refreshToken) {
      state.loading = false;
      renderContacts();
      renderPreview();
    }
  }
}

// ── launcher ────────────────────────────────────────────────────────────────
// Floating by default: drag it anywhere (touch or mouse), a tap opens the panel, and it snaps to the nearest side,
// inside the viewport and clear of the chat box and send button. The position is saved as fractions of the free
// space, so it survives reloads, rotation and the keyboard opening. "Pin to top bar" in Settings puts it in the
// top bar's panel nav (nav[data-tour="panel-buttons"], TopBar.tsx) instead; when that nav isn't on screen it floats.
const LAUNCHER_SIZE = 44;
const LAUNCHER_MARGIN = 8;
const DRAG_THRESHOLD_PX = 8;
const CLICK_SUPPRESS_MS = 400;
const DEFAULT_LAUNCHER = Object.freeze({ pinned: false, rx: 1, ry: 0.72 });
const clamp01 = (n) => (Number.isFinite(n) ? Math.min(Math.max(n, 0), 1) : null);
function normalizeLauncher(value) {
  const v = objectOr(value, {});
  return {
    pinned: v.pinned === true,
    rx: clamp01(Number(v.rx)) ?? DEFAULT_LAUNCHER.rx,
    ry: clamp01(Number(v.ry)) ?? DEFAULT_LAUNCHER.ry,
  };
}
state.launcher = normalizeLauncher(saved?.launcher);

const drag = { active: false, moved: false, pointerId: null, startX: 0, startY: 0, offsetX: 0, offsetY: 0, suppressUntil: 0 };

function buildLauncher() {
  refs.launcher = el(
    "button",
    {
      type: "button",
      class: "cx-launcher",
      title: "Command-X (Alt+Shift+X)",
      "aria-label": "Command-X",
      "aria-pressed": "false",
      "data-alert": "false",
      "data-command-x-launcher": "true",
      onclick: (event) => {
        // A drag ends with a click on some browsers; it must not toggle the panel.
        if (Date.now() < drag.suppressUntil) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        setOpen(!state.open);
      },
      onpointerdown: onLauncherPointerDown,
      onpointermove: onLauncherPointerMove,
      onpointerup: onLauncherPointerUp,
      onpointercancel: onLauncherPointerUp,
    },
    [icon("message", 15, "mari-topbar-accent-icon"), el("span", { class: "cx-launcher-dot", "aria-hidden": "true" })],
  );
}

function topBarNav() {
  const nav = document.querySelector('nav[data-tour="panel-buttons"]');
  if (!nav || !nav.isConnected) return null;
  // On phones the nav is display:contents (no box of its own), so check that it or one of its buttons renders.
  const renders = (node) => node.getClientRects().length > 0;
  return renders(nav) || [...nav.children].some((child) => child !== refs.launcher && renders(child)) ? nav : null;
}

/** Where the floating button may not sit: the chat box row (the box, its send button and the buttons beside it), padded. */
function launcherObstacles() {
  const rects = [];
  const composer = findComposer(readActiveChatId());
  if (composer) {
    const send = findSendButton(composer);
    let row = send ? composer.parentElement : null;
    while (row && send && !row.contains(send)) row = row.parentElement;
    const boxes = [composer, send, row].map((node) => node?.getBoundingClientRect()).filter((r) => r && (r.width || r.height));
    if (boxes.length) {
      rects.push({
        left: Math.min(...boxes.map((r) => r.left)) - LAUNCHER_MARGIN,
        top: Math.min(...boxes.map((r) => r.top)) - LAUNCHER_MARGIN,
        right: Math.max(...boxes.map((r) => r.right)) + LAUNCHER_MARGIN,
        bottom: Math.max(...boxes.map((r) => r.bottom)) + LAUNCHER_MARGIN,
      });
    }
  }
  return rects;
}

function viewportSize() {
  const vv = window.visualViewport;
  return {
    width: Math.round(vv?.width || window.innerWidth || document.documentElement.clientWidth || 0),
    height: Math.round(vv?.height || window.innerHeight || document.documentElement.clientHeight || 0),
  };
}

function launcherSize() {
  return Math.max(refs.launcher.offsetWidth, refs.launcher.offsetHeight) || LAUNCHER_SIZE;
}

/** Pixel spot for a saved fraction: on the saved side, inside the viewport, moved off the chat box if it overlaps. */
function placeFromFractions({ rx, ry }) {
  const { width, height } = viewportSize();
  const size = launcherSize();
  const maxX = Math.max(width - size - LAUNCHER_MARGIN, LAUNCHER_MARGIN);
  const maxY = Math.max(height - size - LAUNCHER_MARGIN, LAUNCHER_MARGIN);
  let left = LAUNCHER_MARGIN + rx * (maxX - LAUNCHER_MARGIN);
  let top = LAUNCHER_MARGIN + ry * (maxY - LAUNCHER_MARGIN);
  for (const box of launcherObstacles()) {
    const overlaps = left < box.right && left + size > box.left && top < box.bottom && top + size > box.top;
    if (!overlaps) continue;
    const above = box.top - size;
    const below = box.bottom;
    top = above >= LAUNCHER_MARGIN ? above : below <= maxY ? below : LAUNCHER_MARGIN;
  }
  left = Math.min(Math.max(left, LAUNCHER_MARGIN), maxX);
  top = Math.min(Math.max(top, LAUNCHER_MARGIN), maxY);
  return { left: Math.round(left), top: Math.round(top) };
}

function fractionsFromPixels(left, top) {
  const { width, height } = viewportSize();
  const size = launcherSize();
  const spanX = Math.max(width - size - 2 * LAUNCHER_MARGIN, 1);
  const spanY = Math.max(height - size - 2 * LAUNCHER_MARGIN, 1);
  return { rx: clamp01((left - LAUNCHER_MARGIN) / spanX), ry: clamp01((top - LAUNCHER_MARGIN) / spanY) };
}

function applyFloatingPosition() {
  if (refs.launcher.dataset.floating !== "true" || drag.active) return;
  const { left, top } = placeFromFractions(state.launcher);
  refs.launcher.style.left = `${left}px`;
  refs.launcher.style.top = `${top}px`;
  refs.launcher.style.right = "auto";
  refs.launcher.style.bottom = "auto";
}

/** Pinned: in the top bar nav, before Settings. Otherwise (or with no top bar on screen): floating. */
function mountLauncher() {
  const nav = state.launcher.pinned ? topBarNav() : null;
  if (nav) {
    if (refs.launcher.parentElement !== nav) {
      const settings = nav.querySelector(':scope > [data-tour="panel-settings"]');
      if (settings) nav.insertBefore(refs.launcher, settings);
      else nav.append(refs.launcher);
    }
    refs.launcher.dataset.floating = "false";
    // The top bar's own button class, so phone layouts size and order it like its neighbours (globals.css).
    refs.launcher.classList.add("mari-topbar-action");
    for (const side of ["left", "top", "right", "bottom"]) refs.launcher.style[side] = "";
    return;
  }
  if (refs.launcher.parentElement !== document.body) document.body.append(refs.launcher);
  refs.launcher.dataset.floating = "true";
  // Off the body, that class would pick up the phone top bar's width:auto !important and padding.
  refs.launcher.classList.remove("mari-topbar-action");
  applyFloatingPosition();
}

function onLauncherPointerDown(event) {
  if (refs.launcher.dataset.floating !== "true") return;
  if (event.button !== undefined && event.button !== 0) return;
  const rect = refs.launcher.getBoundingClientRect();
  Object.assign(drag, {
    active: true,
    moved: false,
    pointerId: event.pointerId ?? null,
    startX: event.clientX,
    startY: event.clientY,
    offsetX: event.clientX - (rect.left || parseFloat(refs.launcher.style.left) || 0),
    offsetY: event.clientY - (rect.top || parseFloat(refs.launcher.style.top) || 0),
  });
  try {
    if (event.pointerId !== undefined) refs.launcher.setPointerCapture?.(event.pointerId);
  } catch {
    /* capture is best effort */
  }
}

function onLauncherPointerMove(event) {
  if (!drag.active) return;
  if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < DRAG_THRESHOLD_PX) return;
  drag.moved = true;
  refs.launcher.dataset.dragging = "true";
  event.preventDefault();
  const { width, height } = viewportSize();
  const size = launcherSize();
  const left = Math.min(Math.max(event.clientX - drag.offsetX, 0), Math.max(width - size, 0));
  const top = Math.min(Math.max(event.clientY - drag.offsetY, 0), Math.max(height - size, 0));
  refs.launcher.style.left = `${Math.round(left)}px`;
  refs.launcher.style.top = `${Math.round(top)}px`;
  refs.launcher.style.right = "auto";
  refs.launcher.style.bottom = "auto";
}

function onLauncherPointerUp(event) {
  if (!drag.active) return;
  drag.active = false;
  try {
    if (drag.pointerId !== null) refs.launcher.releasePointerCapture?.(drag.pointerId);
  } catch {
    /* already released */
  }
  refs.launcher.dataset.dragging = "false";
  if (!drag.moved) return; // a tap: the click that follows opens the panel
  drag.suppressUntil = Date.now() + CLICK_SUPPRESS_MS;
  const left = parseFloat(refs.launcher.style.left) || 0;
  const top = parseFloat(refs.launcher.style.top) || 0;
  const { width } = viewportSize();
  const { ry } = fractionsFromPixels(left, top);
  // Snap to the nearer side.
  const rx = left + launcherSize() / 2 < width / 2 ? 0 : 1;
  state.launcher = { ...state.launcher, rx, ry: ry ?? DEFAULT_LAUNCHER.ry };
  persist();
  applyFloatingPosition();
  if (event?.type === "pointercancel") drag.suppressUntil = 0;
}

function resetLauncherPosition() {
  state.launcher = { ...state.launcher, rx: DEFAULT_LAUNCHER.rx, ry: DEFAULT_LAUNCHER.ry };
  persist();
  mountLauncher();
  setStatus("Launcher position reset.", "ok");
}

function setLauncherPinned(pinned) {
  state.launcher = { ...state.launcher, pinned };
  persist();
  mountLauncher();
  if (pinned && !topBarNav()) setStatus("No top bar on screen here, so the button floats until one shows.", "");
  renderSettings();
}

function onViewportChange() {
  if (refs.launcher) mountLauncher();
}

// Android back: on touch devices an open panel owns one history entry, so Back closes it instead of leaving the chat.
let historyToken = null;
function onPopState() {
  if (historyToken && history.state?.commandX !== historyToken) {
    historyToken = null;
    if (state.open) setOpen(false, { fromHistory: true });
  }
}

function setOpen(open, { fromHistory = false } = {}) {
  state.open = open;
  refs.root.hidden = !open;
  refs.root.dataset.open = open ? "true" : "false";
  refs.launcher.setAttribute("aria-pressed", open ? "true" : "false");
  if (open) {
    setAlert(false);
    if (isTouch() && !historyToken) {
      historyToken = `cx-${Date.now()}`;
      try {
        history.pushState({ ...(history.state || {}), commandX: historyToken }, "");
      } catch (error) {
        historyToken = null;
        marinara.log.debug("history push failed", error);
      }
    }
    void refreshContacts(false);
    renderAll();
    if (!isTouch()) refs.rows.querySelector("input.cx-input")?.focus();
    return;
  }
  if (!fromHistory && historyToken) {
    const ours = history.state?.commandX === historyToken;
    historyToken = null;
    if (ours) history.back();
  }
}

function onKeyDown(event) {
  if (event.altKey && event.shiftKey && (event.key === "X" || event.key === "x" || event.code === "KeyX")) {
    event.preventDefault();
    setOpen(!state.open);
    return;
  }
  if (event.key === "Escape" && state.open && refs.root.contains(document.activeElement)) {
    event.preventDefault();
    setOpen(false);
  }
}

// ── chat changes and finished replies ───────────────────────────────────────
let lastChatId = readActiveChatId();
let chatChangeTimer = null;
function scheduleChatRefresh() {
  if (chatChangeTimer) marinara.clearTimeout(chatChangeTimer);
  chatChangeTimer = marinara.setTimeout(() => {
    chatChangeTimer = null;
    if (state.open) void refreshContacts(false);
  }, CHAT_CHANGE_DEBOUNCE_MS);
}

/** The compose rows and visible text belong to one chat; switching chats drops them and says so. */
function checkChatChange() {
  const chatId = readActiveChatId();
  if (chatId === lastChatId) return;
  lastChatId = chatId;
  const lost = state.rows.filter((row) => rowHasInput(row)).length + (state.visibleText.trim() ? 1 : 0);
  state.rows = defaultRows();
  state.visibleText = "";
  if (refs.visibleInput) refs.visibleInput.value = "";
  if (lost) setStatus(`Chat changed: cleared ${lost} unsent item${lost === 1 ? "" : "s"}.`, "error");
  if (state.open) {
    renderRows();
    renderPreview();
    scheduleChatRefresh();
  } else {
    state.chatId = null;
    state.found = [];
    state.persona = null;
    state.contacts = [];
    state.selected.clear();
    state.showHidden = false;
    state.whisper = { enabled: false, reason: "mode" };
    state.groupMode = null;
  }
}

function onGenerationComplete(event) {
  const chatId = event?.detail?.chatId || readActiveChatId();
  if (chatId) discoveryCache.delete(chatId);
  if (state.open && chatId === state.chatId) void refreshContacts(false);
  void processExpiring(chatId);
}

// ── start ───────────────────────────────────────────────────────────────────
buildShell();
buildLauncher();
mountLauncher();
renderAll();
window.addEventListener("keydown", onKeyDown, true);
window.addEventListener("popstate", onPopState);
window.addEventListener("marinara:generation-complete", onGenerationComplete);
window.addEventListener("resize", onViewportChange);
window.addEventListener("orientationchange", onViewportChange);
window.visualViewport?.addEventListener("resize", onViewportChange);
void processExpiring(lastChatId);

let pollTick = 0;
const pollTimer = marinara.setInterval(() => {
  if (document.hidden) return;
  pollTick += 1;
  // Closed: only keep the launcher mounted, every few ticks. Open: also watch for a chat switch.
  if (!state.open && pollTick % CLOSED_POLL_EVERY !== 0) return;
  mountLauncher();
  checkChatChange();
}, POLL_MS);

marinara.log.info("Command-X ready");

return () => {
  marinara.clearInterval(pollTimer);
  if (saveTimer) marinara.clearTimeout(saveTimer);
  if (chatChangeTimer) marinara.clearTimeout(chatChangeTimer);
  window.removeEventListener("keydown", onKeyDown, true);
  window.removeEventListener("popstate", onPopState);
  window.removeEventListener("marinara:generation-complete", onGenerationComplete);
  window.removeEventListener("resize", onViewportChange);
  window.removeEventListener("orientationchange", onViewportChange);
  window.visualViewport?.removeEventListener("resize", onViewportChange);
  refs.launcher?.remove();
  refs.root?.remove();
};
