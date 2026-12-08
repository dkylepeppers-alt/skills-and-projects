// Command-X core: pure logic with no DOM, network or `marinara` use, so it can be tested on its own.
// build.mjs strips the `export` keywords and puts this file ahead of panel.js in the shipped extension.js.
// Engine references are to Marinara Engine v2.5.3 (6e367fca698cc50a97bc42305a46d42a70f66228).

// ── Routing ───────────────────────────────────────────────────────────────────
// Default for the panel's per-chat Delivery switch (saved in marinara.storage):
// "whisper" = Auto (default): a recipient that is a character card gets a private Roleplay whisper tag
//             [whisper: character="<card>" text="{{COMMAND}} <payload>"] when the chat is a Roleplay chat with
//             Whisper on. Everyone else, and card recipients when Whisper is off or the group is Merged, get the
//             open line {{COMMAND}} {{to=<Name>}} <payload>. With exactly one card whispered in an Individual
//             group, Send posts with the app's /send and then asks that card to answer with /guided respond for.
// "prefix"  = Open line only: every recipient gets {{COMMAND}} {{to=<Name>}} <payload>.
export const ROUTING = "whisper";
export const ROUTING_VALUES = Object.freeze(["whisper", "prefix"]);

// ── Payload format ────────────────────────────────────────────────────────────
export const COMMAND_TOKEN = "{{COMMAND}}";
const RECIPIENT_TEMPLATE = "{{to=<Name>}}";
// Read by the Engine's Roleplay "whisper" command (server/src/services/generation/roleplay-commands.ts).
const WHISPER_TEMPLATE = '[whisper: character="<Card>" text="<Text>"]';
// roleplay-commands.ts parseCommands keeps at most 24 commands per message and drops the rest.
export const MAX_WHISPERS_PER_MESSAGE = 24;

// Default order of a new command set: inner state first, then the action, then forgetting.
export const COMMAND_TYPES = Object.freeze([
  { id: "belief", label: "Belief" },
  { id: "emotion", label: "Emotion" },
  { id: "thought", label: "Thought" },
  { id: "basic", label: "Basic" },
  { id: "memory", label: "Memory" },
]);
export const COMMAND_TYPE_IDS = Object.freeze(COMMAND_TYPES.map((type) => type.id));
/** Types that last: they go into the active-effects record and keep their message from expiring unrecorded. */
export const LASTING_TYPES = Object.freeze(new Set(["belief", "memory"]));

// ── Macro guard ───────────────────────────────────────────────────────────────
// Bare names the app's macro engine replaces inside {{…}} (shared/src/utils/macro-engine.ts), lower-cased.
// Its last pass also replaces any {{word}} named like a preset or chat variable, which no list can cover,
// so single-word payloads get a warning instead (see payloadMacroWarning).
const APP_MACRO_NAMES = new Set([
  "appearance", "backstory", "char", "char_about", "character", "characterphonetic", "characters", "charname",
  "charnamephonetic", "charphonetic", "charposthistory", "charsysinfo", "chatid", "convo_behavior",
  "convo_display", "date", "datetime", "description", "else", "example", "group", "idle_duration", "input",
  "isotime", "lastgenerationtype", "lorebooksize", "lowercase", "model", "newline", "noop", "original", "persona",
  "persona_about", "personaappearance", "personabackstory", "personadescription", "personapersonality",
  "personapublicface", "personascenario", "personality", "publicface", "random", "reasoning", "scenario",
  "speaker", "speakerphonetic", "time", "timezone", "trim", "trimend", "trimstart", "uppercase", "user",
  "username", "usernamephonetic", "userphonetic", "weekday",
]);
const MACRO_PREFIX = /^(random|roll|var|getvar|setvar|addvar|addnumvar|incvar|decvar|agent|outlet)\s*[:.]/i;
// {{<21-character card id>}} and {{persona-<id>}} pull in a card's fields (macro-engine.ts reference ids).
const CARD_REFERENCE = /^(persona-[A-Za-z0-9_-]+|[A-Za-z0-9_-]{21})(\.[A-Za-z]+)?$/;

/** Why the app would rewrite {{value}}, or null when it leaves it alone. */
export function payloadMacroError(value) {
  const v = String(value ?? "").trim();
  if (!v) return null;
  const lower = v.toLowerCase();
  const reworded = `The app reads {{${v}}} as its own macro. Reword it.`;
  if (APP_MACRO_NAMES.has(lower)) return reworded;
  if (/^[#/@]/.test(v)) return `A command can't start with "${v[0]}": the app reads {{${v[0]}…}} as macro syntax.`;
  // {{banned …}} is a content-filter macro: the app deletes the whole block, whatever follows the word.
  if (/^banned(\s|$)/i.test(v)) return reworded;
  if (v.includes("::") || MACRO_PREFIX.test(v) || CARD_REFERENCE.test(v)) return reworded;
  return null;
}

/** A soft warning for a single word, which a preset or chat variable of the same name would replace. */
export function payloadMacroWarning(value) {
  const v = String(value ?? "").trim();
  return /^\w+$/.test(v) && !payloadMacroError(v)
    ? `If a preset or chat variable is named "${v}", the app swaps it in. Add a word to be safe.`
    : null;
}

/** One-line field text: no newlines and no braces, so a field can't break the line's syntax. */
export function cleanField(value) {
  return String(value ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[{}]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Quoted-parameter escaping the Engine decodes (character-commands.ts decodeQuotedParamValue): \\ and \". */
export function escapeQuoted(value) {
  return String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function recipientToken(name) {
  const clean = cleanField(name);
  return clean ? RECIPIENT_TEMPLATE.split("<Name>").join(clean) : "";
}

/** The part of a payload after {{COMMAND}} (and the recipient tag). Returns { body } or { error }. */
export function buildPayloadBody(spec) {
  const type = spec && spec.type;
  const freeText = (value, missing) => {
    const text = cleanField(value);
    if (!text) return { error: missing };
    const error = payloadMacroError(text);
    return error ? { error } : { text };
  };
  if (type === "basic") {
    const { text, error } = freeText(spec.action, "Type the action.");
    return error ? { error } : { body: `{{${text}}}` };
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
    const { text, error } = freeText(spec.proposition, "Type the belief.");
    return error ? { error } : { body: `{{BELIEVE}} {{${text}}}` };
  }
  if (type === "thought") {
    const { text, error } = freeText(spec.thought, "Type the thought.");
    return error ? { error } : { body: `{{THOUGHT}} {{${text}}}` };
  }
  return { error: "Pick a command type." };
}

/** The free-text field a spec puts inside {{…}} on its own, for the single-word warning. */
export function specFreeText(spec) {
  if (!spec) return "";
  if (spec.type === "basic") return cleanField(spec.action);
  if (spec.type === "belief") return cleanField(spec.proposition);
  if (spec.type === "thought") return cleanField(spec.thought);
  return "";
}

/**
 * Recipients as { name, card?, cardId? }: `card` is the exact character-card name when the recipient is a card in
 * the chat. Plain strings are cardless names. Unique by name (case-insensitive), in the order given.
 */
export function normalizeRecipients(recipients) {
  const seen = new Set();
  const out = [];
  for (const raw of Array.isArray(recipients) ? recipients : []) {
    const item = typeof raw === "string" ? { name: raw } : raw || {};
    const name = cleanField(item.name);
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    const card = typeof item.card === "string" ? item.card.replace(/[\r\n]+/g, " ").trim() : "";
    out.push(card ? { name, card, ...(item.cardId ? { cardId: item.cardId } : {}) } : { name });
  }
  return out;
}

function openLine(body, name) {
  return `${COMMAND_TOKEN} ${recipientToken(name)} ${body}`;
}

function whisperLine(body, card) {
  return WHISPER_TEMPLATE.split("<Card>")
    .join(escapeQuoted(card))
    .split("<Text>")
    .join(escapeQuoted(`${COMMAND_TOKEN} ${body}`));
}

/**
 * One line per recipient: a whisper tag for a card when `whisper` is true, otherwise the open to= line.
 * Every line names its recipient; a payload with nobody to receive it is an error. Returns { lines, error }.
 */
export function buildPayloadLines(spec, recipients, { whisper = false } = {}) {
  const { body, error } = buildPayloadBody(spec);
  if (error) return { lines: [], error };
  const list = normalizeRecipients(recipients);
  if (!list.length) return { lines: [], error: "Pick who it's for." };
  return {
    lines: list.map((recipient) =>
      whisper && recipient.card ? whisperLine(body, recipient.card) : openLine(body, recipient.name),
    ),
    error: null,
  };
}

/**
 * Command sets: each set sends its own commands to its own recipients, in set order, rows in their order.
 * sets: [{ recipients, specs }]. Sets with no commands are skipped; a set with commands and nobody to receive
 * them is an error. Returns { groups: [{ index, lines }], lines, errors }.
 */
export function composeSets(sets, options = {}) {
  const groups = [];
  const errors = [];
  (Array.isArray(sets) ? sets : []).forEach((set, index) => {
    const specs = Array.isArray(set?.specs) ? set.specs : [];
    if (!specs.length) return;
    const recipients = normalizeRecipients(set.recipients);
    if (!recipients.length) {
      errors.push(`Set ${index + 1}: pick who it's for.`);
      return;
    }
    const lines = [];
    for (const spec of specs) {
      const built = buildPayloadLines(spec, recipients, options);
      if (built.error) errors.push(`Set ${index + 1}: ${built.error}`);
      else lines.push(...built.lines);
    }
    if (lines.length) groups.push({ index, lines });
  });
  return { groups, lines: groups.flatMap((group) => group.lines), errors };
}

export const isWhisperLine = (line) => typeof line === "string" && line.startsWith("[whisper");
export const countWhispers = (lines) => lines.filter(isWhisperLine).length;

/** The full chat message: optional visible text plus payload lines, one per line, in written order. */
export function composeMessage({ visibleText = "", visiblePosition = "before", lines = [] } = {}) {
  const visible = String(visibleText ?? "").trim();
  const payload = lines.filter((line) => typeof line === "string" && line.trim());
  if (!visible) return payload.join("\n");
  return visiblePosition === "after" ? [...payload, visible].join("\n") : [visible, ...payload].join("\n");
}

/** Moves the item with `id` by `delta` places. Returns a new array; unchanged when the move is out of range. */
export function moveItem(list, id, delta) {
  const from = list.findIndex((item) => item.id === id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

// ── Whisper availability ─────────────────────────────────────────────────────
/**
 * Whether the Engine will turn a user's [whisper] tag into a private whisper in this chat. Mirrors
 * isRoleplayCommandEnabled(metadata, "whisper") (shared/src/types/roleplay-command.ts) and the Roleplay-only
 * user-command preparer (server/src/services/storage/chats.storage.ts). Returns { enabled, reason }.
 */
export function whisperAvailability(chat) {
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

/** Whether card recipients get whisper tags. groupMode is null for a single-character chat. */
export function resolveRouting(routing, availability, groupMode) {
  if (routing !== "whisper") return { whisper: false, reason: "override" };
  if (!availability || !availability.enabled) return { whisper: false, reason: availability?.reason || "mode" };
  if (groupMode === "merged") return { whisper: false, reason: "merged" };
  return { whisper: true, reason: null };
}

/** "individual" | "merged" for a group chat, null for one card. */
export function groupModeOf(chat) {
  const cardCount = Array.isArray(chat?.characterIds) ? chat.characterIds.length : 0;
  return cardCount > 1 ? (chat?.metadata?.groupChatMode === "individual" ? "individual" : "merged") : null;
}

/** Same key the Engine matches whisper recipients by (shared/src/utils/character-lookup-name.ts). */
export function lookupKey(name) {
  return String(name ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

/** The app's /guided target for one card: quoted when the name allows it (slash-commands.ts splitLeadingQuotedTarget). */
export function guidedCommand(card) {
  const name = String(card ?? "").replace(/[\r\n]+/g, " ").trim();
  return /["']/.test(name) ? `/guided respond for ${name}` : `/guided respond for "${name}"`;
}

/** Whisper results the Engine saved on a user message (extra.roleplayCommandActivity). */
const WHISPER_ERRORS = {
  "roleplay.commands.errors.whisperRecipient": "no single card in this chat has that name",
  "roleplay.commands.errors.disabled": "Whisper is off in this chat",
  "roleplay.commands.errors.invalidPrivate": "the tag didn't parse",
};
export function whisperResults(extra) {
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

/**
 * The lasting items that actually reached their recipient. With whisper routing on, a card recipient's items count
 * only when the saved message shows a delivered whisper to that card; open-line items always count.
 * Returns { items, dropped } where dropped is the number of items left out.
 */
export function deliveredLasting(items, { whisper = false, extra = null } = {}) {
  const list = Array.isArray(items) ? items : [];
  if (!whisper) return { items: list, dropped: 0 };
  const delivered = new Set(whisperResults(extra).delivered.map((name) => lookupKey(name)));
  const kept = list.filter((item) => !item.card || delivered.has(lookupKey(item.card)));
  return { items: kept, dropped: list.length - kept.length };
}

// ── Recipient merge ───────────────────────────────────────────────────────────
// Source rank: the lower one is canonical when two sources name the same person.
export const SOURCE_RANK = Object.freeze({ chat: 0, tracker: 1, npc: 2, lore: 3, added: 4 });

export function nameTokens(name) {
  const key = lookupKey(cleanField(name));
  return key ? key.split(" ") : [];
}

/** True when the shorter name's tokens are the first tokens of the longer one ("mia" / "mia torres"). Whole tokens only. */
export function isTokenPrefix(a, b) {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (!short.length || short.length === long.length) return false;
  return short.every((token, index) => token === long[index]);
}

/**
 * Matcher for the chat's user identity. persona = { ids: [personaId, personaCharacterId], names: [name, convoDisplayName] }.
 * A card is excluded by id or exact name; other sources by id, exact name, or token prefix ("Dalton" / "Dalton Peppers").
 */
export function personaMatcher(persona) {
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
export function mergeRecipients(found, { persona = null, added = [], hidden = [] } = {}) {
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
export function lorebookTiedToChat(book, { chatId, characterIds = [], activeLorebookIds = [] } = {}) {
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

// ── Active effects (BELIEVE and FORGET outlive their message) ────────────────
// A per-chat record: { bookId, recipients: { [key]: { name, cardId, entryId, beliefs: [...], forgets: [...] } } }.
// The panel writes one locked, constant entry per recipient into a lorebook owned by the chat, limited to that
// card's turns when the recipient is a card (lorebook entry characterFilter "include").
// Effects are never dropped automatically; past this many in one list the panel suggests clearing old ones.
export const EFFECTS_LONG_LIST = 12;
const ANCHOR_CHARS = 160;

/** The end of a message, cleaned to one line, for "before this moment: …" anchors. */
export function anchorExcerpt(text, limit = ANCHOR_CHARS) {
  const clean = String(text ?? "")
    .replace(/\[(whisper|notes)[^\]]*\]/gi, " ")
    .replace(/[{}]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return "";
  return clean.length > limit ? `…${clean.slice(clean.length - limit).replace(/^\S*\s/, "")}` : clean;
}

/** Lasting items from composed sets: [{ key, name, card?, cardId?, type, text }] for each belief and forget per recipient. */
export function lastingItems(sets) {
  const out = [];
  for (const set of Array.isArray(sets) ? sets : []) {
    const recipients = normalizeRecipients(set?.recipients);
    for (const spec of Array.isArray(set?.specs) ? set.specs : []) {
      if (!LASTING_TYPES.has(spec?.type) || buildPayloadBody(spec).error) continue;
      const text = spec.type === "belief" ? cleanField(spec.proposition) : cleanField(spec.timeframe);
      for (const recipient of recipients) {
        out.push({
          key: nameTokens(recipient.name).join(" "),
          name: recipient.name,
          ...(recipient.card ? { card: recipient.card } : {}),
          ...(recipient.cardId ? { cardId: recipient.cardId } : {}),
          type: spec.type,
          text,
        });
      }
    }
  }
  return out;
}

const emptyRecord = () => ({ bookId: null, recipients: {} });
export function normalizeEffects(value) {
  const record = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const recipients = {};
  for (const [key, raw] of Object.entries(record.recipients && typeof record.recipients === "object" ? record.recipients : {})) {
    if (!raw || typeof raw !== "object" || !cleanField(raw.name)) continue;
    const list = (items) => (Array.isArray(items) ? items.filter((item) => item && item.id && cleanField(item.text)) : []);
    recipients[key] = {
      name: cleanField(raw.name),
      cardId: typeof raw.cardId === "string" && raw.cardId ? raw.cardId : null,
      entryId: typeof raw.entryId === "string" && raw.entryId ? raw.entryId : null,
      beliefs: list(raw.beliefs),
      forgets: list(raw.forgets),
    };
  }
  return { bookId: typeof record.bookId === "string" && record.bookId ? record.bookId : null, recipients };
}

/**
 * Adds lasting items to a record. A belief already held word-for-word moves to the end instead of repeating, so
 * A, not-A, A leaves A last. Nothing is evicted: effects stay until removed in the panel.
 * Returns { record, changed: Set of recipient keys }.
 */
export function addEffects(record, items, { at = "", anchor = "", newId = () => Math.random().toString(36).slice(2, 10) } = {}) {
  const next = normalizeEffects(record ?? emptyRecord());
  const changed = new Set();
  for (const item of Array.isArray(items) ? items : []) {
    if (!item?.key || !LASTING_TYPES.has(item.type) || !cleanField(item.text)) continue;
    const current = next.recipients[item.key] ?? { name: item.name, cardId: null, entryId: null, beliefs: [], forgets: [] };
    const recipient = { ...current, name: cleanField(item.name) || current.name, cardId: item.cardId || current.cardId };
    const text = cleanField(item.text);
    if (item.type === "belief") {
      const same = (belief) => belief.text.toLowerCase() === text.toLowerCase();
      const held = recipient.beliefs.find(same);
      recipient.beliefs = [...recipient.beliefs.filter((belief) => !same(belief)), held ? { ...held, at } : { id: newId(), text, at }];
    } else {
      recipient.forgets = [...recipient.forgets, { id: newId(), text, anchor: anchorExcerpt(anchor), at }];
    }
    next.recipients[item.key] = recipient;
    changed.add(item.key);
  }
  return { record: next, changed };
}

/** Removes one effect, or every effect of a recipient when effectId is null. Returns { record, changed }. */
export function removeEffect(record, key, effectId = null) {
  const next = normalizeEffects(record);
  const recipient = next.recipients[key];
  if (!recipient) return { record: next, changed: new Set() };
  next.recipients[key] = {
    ...recipient,
    beliefs: effectId ? recipient.beliefs.filter((item) => item.id !== effectId) : [],
    forgets: effectId ? recipient.forgets.filter((item) => item.id !== effectId) : [],
  };
  return { record: next, changed: new Set([key]) };
}

export const hasEffects = (recipient) => !!recipient && (recipient.beliefs.length > 0 || recipient.forgets.length > 0);

/** The lorebook entry text for one recipient's active effects. {{user}} is left for the app to fill in. */
export function effectsEntryContent(recipient) {
  const name = cleanField(recipient.name);
  const lines = [
    `Active Command-X effects for ${name}. Private to ${name}: never announced, explained or mentioned, and never written as arriving. In these lines "you" is ${name} and "I" or "me" is {{user}}.`,
  ];
  if (recipient.beliefs.length) {
    lines.push(`${name} believes:`, ...recipient.beliefs.map((belief) => `- ${belief.text}`));
  }
  if (recipient.forgets.length) {
    lines.push(
      `${name} has no memory of:`,
      ...recipient.forgets.map((forget) =>
        forget.anchor
          ? `- ${forget.text} (story time), up to this moment: "${forget.anchor}"`
          : `- ${forget.text} (story time), up to when it was set`,
      ),
    );
  }
  return lines.join("\n");
}

/** Body for POST/PATCH /api/lorebooks/:id/entries (shared/src/schemas/lorebook.schema.ts createLorebookEntrySchema). */
export function effectsEntryBody(recipient) {
  const cardId = recipient.cardId || null;
  return {
    name: `Command-X effects: ${cleanField(recipient.name)}`,
    content: effectsEntryContent(recipient),
    description: "Written by the Command-X extension. Edit the effects in its panel; changes here are overwritten.",
    keys: [],
    enabled: true,
    constant: true,
    position: 0,
    order: 50,
    role: "system",
    locked: true,
    tag: "command-x-effects",
    characterFilterMode: cardId ? "include" : "any",
    characterFilterIds: cardId ? [cardId] : [],
  };
}

/** Body for POST /api/lorebooks: a book owned by the chat, so it applies there and nowhere else. */
export function effectsBookBody(chatId, chatName) {
  const label = cleanField(chatName) || "chat";
  return {
    name: `Command-X effects — ${label}`.slice(0, 200),
    description: "Lasting Command-X beliefs and forgotten time for one chat. Kept by the Command-X extension.",
    category: "world",
    chatId,
    enabled: true,
    // The schema default is a 2048-token cap per book, which a long record could exceed; 0 means no cap.
    tokenBudget: 0,
    tags: ["command-x"],
  };
}

// ── Expiry ────────────────────────────────────────────────────────────────────
/**
 * Whether a sent message may later be hidden from the AI. Never when it carries visible text (ordinary dialogue
 * stays). A BELIEVE or FORGET may expire only once the active-effects record holds it.
 */
export function expiryEligible({ types = [], visibleText = "", recorded = false } = {}) {
  if (String(visibleText ?? "").trim()) return false;
  if ([...types].some((type) => LASTING_TYPES.has(type))) return recorded === true;
  return true;
}

// ── Storage housekeeping ─────────────────────────────────────────────────────
export const CHAT_MEMORY_LIMIT = 60;
/** Format of the saved expiry queue. Queues from 1.0.0 carry no format and were built without expiryEligible. */
export const EXPIRING_FORMAT = 2;
export function loadExpiring(saved, enabled) {
  if (!enabled || saved?.expiringFormat !== EXPIRING_FORMAT || !Array.isArray(saved?.expiring)) return [];
  return saved.expiring.filter((item) => item && item.chatId && item.messageId);
}
/**
 * Keeps per-chat maps to the most recently used chats. touched: { [chatId]: ms }. Returns pruned copies.
 * Chats not in `touched` count as oldest.
 */
export function pruneChatMaps(maps, touched, limit = CHAT_MEMORY_LIMIT) {
  const ids = new Set(Object.values(maps).flatMap((map) => Object.keys(map ?? {})));
  for (const id of Object.keys(touched ?? {})) ids.add(id);
  const keep = new Set(
    [...ids].sort((a, b) => (Number(touched?.[b]) || 0) - (Number(touched?.[a]) || 0)).slice(0, limit),
  );
  const pick = (map) => Object.fromEntries(Object.entries(map ?? {}).filter(([id]) => keep.has(id)));
  return {
    maps: Object.fromEntries(Object.entries(maps).map(([name, map]) => [name, pick(map)])),
    touched: pick(touched),
  };
}
