// Registers the Strip Poker engine and the [strip-poker] conversation command, and serves what the game needs beyond
// Poker under /api/strip-poker: each player's starting clothes for the setup screen, and what follows a hand (the
// outcome message, the characters' reactions and the picture of the table).
//
// The board asks for each hand's follow-up, but only the hand's number comes from it: the outcome itself is read from
// the Engine's saved game. The Engine's own routes are called through app.inject, which keeps image API keys in the
// Engine, so the package needs no `network` permission.
//
// In a Roleplay chat, where the Engine plays no turn games, the table itself is here too (table.ts).
import { forgeEngineInjectHeaders } from "@forge-kit/engine-local-auth.mjs";
import { parseOutfit } from "../../../../shared/src/features/turn-games/strip-poker/clothing.js";
import { pokerEngine } from "../../../../shared/src/features/turn-games/strip-poker/engine.js";
import type { PokerPublicView, PokerState, StripHandOutcome } from "../../../../shared/src/features/turn-games/strip-poker/types.js";
import {
  outcomeLine,
  outcomeText,
  recapText,
  picturePrompt,
  statedAge,
  provenAdult,
  type Player,
  type StyleProfile,
} from "./outcome.js";
import { applyBotMove, createTables, moveMessages, tableContext, type TableFiles } from "./table.js";
import {
  NARRATOR_ID,
  newEvents,
  reactionMessages,
  readReactions,
  TALK_LINES,
  talkMessages,
  worthTalking,
  type TalkScene,
} from "./talk.js";

type Cleanup = () => void | Promise<void>;
type Json = Record<string, unknown>;

interface CardRow {
  id: string;
  data: unknown;
  avatarPath?: string | null;
}

interface ChatRecord {
  mode?: string;
  characterIds: string[];
  personaId: string | null;
  /** The card the user plays, which may be one from Characters. That one's seat is "human", like a chat without any. */
  player?: { id: string; library: "persona" | "character" } | null;
  connectionId: string | null;
  metadata: unknown;
}

interface StartContext {
  chatId: string;
  botCharacterIds: string[];
  humanSeatId: string;
}

interface Model {
  chatComplete(
    messages: Array<{ role: "system" | "user"; content: string }>,
    options: { temperature?: number; maxTokens?: number; signal?: AbortSignal },
  ): Promise<{ content: string | null }>;
}

interface MessageRow {
  id: string;
  role: string;
  characterId: string | null;
  content: string;
  extra: string;
  /** A Roleplay message as the chat's agents may read it, whispers and all. */
  agentContent?: string;
}

// Structural: the server bundle may not import Engine storage, db or logger modules, only use what activation passes.
interface Runtime {
  json: { parseJsonish(raw: string): unknown };
  logger: { warn(error: unknown, message: string, ...args: unknown[]): void };
  languageModels: {
    resolveForRequest(request: { connectionId?: string | null; chatConnectionId?: string | null }): Promise<Model>;
  };
  persistence: {
    getChat(chatId: string): Promise<ChatRecord | null>;
    listMessages(chatId: string): Promise<MessageRow[]>;
    appendMessages(
      chatId: string,
      inputs: Array<{ role: "assistant" | "narrator"; characterId: string | null; content: string; extra?: Json }>,
    ): Promise<Array<{ id: string }>>;
    updateChatMetadata(input: { chatId: string; metadata: Json; updatedAt: string }): Promise<void>;
    /** Capability API 1.341: the Engine's queued patch. Keys merge; undefined removes one. */
    patchChatMetadata?(chatId: string, patch: (current: Json) => Json | Promise<Json>): Promise<void>;
  };
  resources: {
    getCharacters(ids: string[]): Promise<CardRow[]>;
    listPersonas(ids: string[]): Promise<CardRow[]>;
  };
  wardrobe?: {
    active(
      ownerId: string,
      options: { chatId: string },
    ): Promise<{ outfit: { name: string; description: string; summary: string } | null }>;
  };
  integrations?: {
    images: {
      save(chatId: string, base64: string, ext: string): string;
      addToChatGallery?(input: Json): Promise<{ id: string }>;
    };
  };
}

interface RouteContext {
  params: Record<string, string>;
  body: unknown;
}

interface ActivationContext {
  app: {
    inject(options: { method: string; url: string; headers?: Record<string, string>; payload?: unknown }): Promise<{
      statusCode: number;
      body: string;
    }>;
    activeGenerations?: Map<string, unknown>;
  };
  api: {
    runtime: Runtime;
    /** The package's own folder (Capability API 1.866). */
    files: TableFiles;
    media: { read(url: string): Promise<{ bytes: Uint8Array; mimeType: string } | null> };
    registerTurnGameEngine(engine: typeof pokerEngine): Cleanup;
    registerConversationCommand(registration: {
      commandType: string;
      tags: string[];
      startConfig?: (context: StartContext) => Promise<{ config: unknown; botCharacterIds: string[] } | null>;
    }): Cleanup;
    registerPromptContext(
      contributor: (request: { chatId: string; mode: string; targetCharacterIds?: string[] }) => Promise<string | null>,
    ): Cleanup;
    registerRoutes(
      routes: Array<{ method: "GET" | "POST"; path: string; handler(request: Request, context: RouteContext): unknown }>,
      options: { prefix: string },
    ): Promise<Cleanup>;
  };
}

type Table = StripHandOutcome["table"];

/** What follows one hand. Kept for the life of the server, so a reload of the page finds it again. */
interface FollowUp {
  posted: Promise<string>;
  reactions: Promise<void>;
  picture: Promise<"ready" | "failed" | "none">;
}

const ADULT_AGE = 18;
const REACTION_TIMEOUT_MS = 90_000;
/** How many of the chat's messages the characters remember when they talk or play. */
const RECENT_MESSAGES = 24;
/** The most characters at a table, beside the user. */
const MAX_BOTS = 7;
/** The outfit of a player nothing else dresses. */
const EVERYDAY = "shoes, socks, t-shirt, jeans, underwear";
const PICTURE = { width: 1216, height: 832 };
/** The Engine sends at most this many reference pictures to the provider. */
const MAX_REFERENCES = 4;
/** The longest prompt a user may send. */
const MAX_PROMPT_CHARS = 4000;
/** Where the chat keeps the agents a game took off. */
const PAUSED_KEY = "stripPokerPausedAgents";
const NAME = "strip poker table";
const OVERRIDE_ID = "avatar:strip-poker-table";

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const record = (value: unknown): Json => {
  if (typeof value === "string") {
    try {
      return record(JSON.parse(value));
    } catch {
      return {};
    }
  }
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {};
};
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function base64Of(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/**
 * Splits a "data:image/<type>;base64,<data>" picture. Plain string work, no regular expression: a picture runs to
 * several megabytes, and a regular expression over it ran out of stack and lost the picture on some hands.
 */
function dataUrlParts(value: unknown): { type: string; data: string } | null {
  if (typeof value !== "string" || !value.startsWith("data:image/")) return null;
  const comma = value.indexOf(",", 11);
  const header = comma < 0 ? "" : value.slice(11, comma);
  if (!header.endsWith(";base64")) return null;
  const type = header.slice(0, -7).toLowerCase();
  const data = value.slice(comma + 1).trim();
  return /^[a-z]{2,10}$/.test(type) && data ? { type, data } : null;
}

/** Whether this chat's table is the package's own: the Engine has turn games in Conversation only. */
const isRoleplay = (chat: ChatRecord) => chat.mode === "roleplay";
/** Whether one narrator voices the whole cast of this chat. */
const isNarrated = (chat: ChatRecord) =>
  isRoleplay(chat) && chat.characterIds.length > 1 && record(chat.metadata).groupChatMode !== "individual";

/** The human's seat, as the Engine names it. */
const humanSeatOf = (chat: ChatRecord) => chat.personaId || "human";

function playerOf(row: CardRow): Player & { minor: boolean; adult: boolean } {
  const card = record(row.data);
  const extensions = record(card.extensions);
  const appearance = text(extensions.appearance) || text(card.appearance);
  const about = [card.description, card.personality, appearance && `Appearance: ${appearance}`].map(text).filter(Boolean);
  // A stated age field first, then the labelled or written age in the card's text.
  const age = statedAge(`age: ${text(String(extensions.age ?? card.age ?? ""))}`) ?? statedAge(about.join("\n"));
  return {
    id: row.id,
    name: text(card.name) || row.id,
    about: about.join("\n").slice(0, 2500),
    looks: (appearance || text(card.description)).replace(/\s+/g, " ").slice(0, 350),
    avatarPath: row.avatarPath ?? null,
    minor: age !== null && age < ADULT_AGE,
    // For the picture only: uncovered needs a stated adult age (see provenAdult).
    adult: provenAdult([extensions.age, card.age], [card.description, card.personality].map(text).join("\n")),
  };
}

export async function activate({ app, api }: ActivationContext) {
  const { runtime } = api;
  const followUps = new Map<string, FollowUp>();
  const tables = createTables(api.files);

  async function engineCall(method: string, url: string, payload?: unknown): Promise<unknown> {
    const response = await app.inject({
      method,
      url,
      headers: { ...forgeEngineInjectHeaders(), "x-marinara-csrf": "1" },
      ...(payload === undefined ? {} : { payload }),
    });
    if (response.statusCode >= 300) {
      throw new Error(`${method} ${url} answered ${response.statusCode}: ${text(record(response.body).error).slice(0, 300)}`);
    }
    return JSON.parse(response.body || "null");
  }

  /** Everyone who can sit down in the chat, by seat id: the persona and the chat's characters. */
  async function playersIn(chat: ChatRecord) {
    const { player = chat.personaId ? { id: chat.personaId, library: "persona" } : null } = chat;
    const [characters, own] = await Promise.all([
      chat.characterIds.length ? runtime.resources.getCharacters(chat.characterIds) : [],
      !player
        ? []
        : player.library === "character"
          ? runtime.resources.getCharacters([player.id])
          : runtime.resources.listPersonas([player.id]),
    ]);
    return new Map([
      ...characters.map((row) => [row.id, playerOf(row)] as const),
      ...own.map((row) => [humanSeatOf(chat), playerOf(row)] as const),
    ]);
  }

  /** The end of the chat with everyone's name on their lines. Hidden messages and the game's own score cards are left out. */
  async function recentTalk(chatId: string, chat: ChatRecord, players: ReadonlyMap<string, Player>, count = RECENT_MESSAGES) {
    const messages = await runtime.persistence.listMessages(chatId);
    return messages
      .filter((message) => {
        const extra = record(message.extra);
        return !(extra.hiddenFromAI === true || extra.stripPokerHand || extra.stripPokerRecap || extra.stripPokerPicture);
      })
      .slice(-count)
      .map((message) => {
        const who =
          message.role === "user"
            ? players.get(humanSeatOf(chat))?.name || "User"
            : (!isNarrated(chat) && players.get(message.characterId ?? "")?.name) || (isRoleplay(chat) ? "Narrator" : "Table");
        // A roleplay reply is long, and how it ends is what the next line answers.
        return `${who}: ${(message.agentContent ?? message.content).slice(isRoleplay(chat) ? -1500 : -800)}`;
      })
      .join("\n");
  }

  /** The model that voices this chat's characters: the chat's own, or else the one agents use. */
  async function voiceModel(chat: ChatRecord): Promise<Model> {
    const { connectionId } = chat;
    const own = connectionId ? await runtime.languageModels.resolveForRequest({ connectionId }).catch(() => null) : null;
    return own ?? runtime.languageModels.resolveForRequest({ chatConnectionId: connectionId });
  }

  async function talkScene(chatId: string, chat: ChatRecord, view: PokerPublicView, players: Awaited<ReturnType<typeof playersIn>>): Promise<TalkScene> {
    return {
      form: isNarrated(chat) ? "narrated" : isRoleplay(chat) ? "characters" : "conversation",
      persona: players.get(humanSeatOf(chat)) ?? null,
      recent: await recentTalk(chatId, chat, players),
      dealer: players.get(view.dealerCharacterId ?? "")?.name ?? null,
    };
  }

  /** Has the model write a moment's lines. A narrated chat has one speaker, the scene itself. */
  async function writeLines(chat: ChatRecord, prompt: ReturnType<typeof talkMessages>, speaking: readonly Player[], most: number) {
    const model = await voiceModel(chat);
    const { content } = await model.chatComplete(prompt, {
      temperature: 0.9,
      maxTokens: 4096,
      signal: AbortSignal.timeout(REACTION_TIMEOUT_MS),
    });
    const speakers = isNarrated(chat) ? [{ id: NARRATOR_ID, name: "Narrator" }] : speaking;
    const lines = readReactions(runtime.json.parseJsonish(content ?? ""), speakers, isNarrated(chat) ? 1 : most);
    if (!lines) throw new Error("The model's answer held no reactions.");
    return lines;
  }

  async function postLines(chatId: string, chat: ChatRecord, lines: ReadonlyArray<{ id: string; text: string }>) {
    if (!lines.length) return;
    await runtime.persistence.appendMessages(
      chatId,
      lines.map((line) =>
        isNarrated(chat)
          ? { role: "narrator" as const, characterId: null, content: line.text }
          : { role: "assistant" as const, characterId: line.id, content: line.text },
      ),
    );
  }

  async function clothesOf(chatId: string, ownerId: string): Promise<{ outfit: string | null; items: string[] }> {
    const { outfit } = (await runtime.wardrobe?.active(ownerId, { chatId })) ?? { outfit: null };
    if (!outfit) return { outfit: null, items: [] };
    const items = parseOutfit(outfit.description);
    return { outfit: outfit.name, items: items.length ? items : parseOutfit(`${outfit.summary}, ${outfit.name}`) };
  }

  /**
   * Clothes for players with no Wardrobe outfit: one model call reads the recent chat and each card for what they
   * wear now. Anyone it can't place gets an ordinary everyday outfit, so nobody starts with nothing.
   */
  async function guessedClothes(
    chatId: string,
    chat: ChatRecord,
    missing: Array<{ seatId: string; name: string; player: (Player & { minor: boolean }) | undefined }>,
  ): Promise<Map<string, string[]>> {
    const found = new Map<string, string[]>();
    try {
      const recent = await recentTalk(chatId, chat, await playersIn(chat), 30);
      const people = missing
        .map((m) => `- ${m.name} (id ${m.seatId})${m.player?.about ? `: ${m.player.about.slice(0, 1200)}` : ""}`)
        .join("\n");
      const model = await runtime.languageModels.resolveForRequest({ chatConnectionId: chat.connectionId });
      const { content } = await model.chatComplete(
        [
          {
            role: "system",
            content:
              "You list what people are wearing right now, for a game of strip poker. Use the recent chat first, then each " +
              "person's description. Give every separate article (shoes, socks, underwear and accessories included), " +
              "outermost first. Where nothing says, give a plausible everyday outfit for that person. " +
              'Answer with JSON only: {"<id>": ["article", ...], ...}.',
          },
          { role: "user", content: `People:\n${people}\n\nRecent chat:\n${recent}` },
        ],
        { temperature: 0.3, maxTokens: 2048, signal: AbortSignal.timeout(REACTION_TIMEOUT_MS) },
      );
      const parsed = record(runtime.json.parseJsonish(content ?? ""));
      for (const m of missing) {
        const value = parsed[m.seatId] ?? parsed[m.name];
        const items = (Array.isArray(value) ? value : typeof value === "string" ? [value] : [])
          .flatMap((item) => (typeof item === "string" ? parseOutfit(item) : []))
          .slice(0, 14);
        if (items.length) found.set(m.seatId, items);
      }
    } catch (error) {
      runtime.logger.warn(error, "[strip-poker] could not read clothes from the chat");
    }
    return found;
  }

  async function seatsFor(chatId: string, chat: ChatRecord) {
    const players = await playersIn(chat);
    const human = humanSeatOf(chat);
    const seats = await Promise.all(
      [human, ...chat.characterIds].map(async (seatId) => ({
        seatId,
        human: seatId === human,
        // The card's own name: the Engine says "You" for a persona taken from the character library.
        name: players.get(seatId)?.name ?? "Player",
        minor: players.get(seatId)?.minor ?? false,
        // Drawn under the blanket: the card states no adult age (see provenAdult).
        blanket: !!players.get(seatId) && players.get(seatId)?.minor !== true && players.get(seatId)?.adult !== true,
        ...(await clothesOf(chatId, players.get(seatId)?.id ?? seatId).catch((error) => {
          runtime.logger.warn(error, "[strip-poker] could not read the outfit of %s", seatId);
          return { outfit: null as string | null, items: [] as string[] };
        })),
      })),
    );
    const missing = seats.filter((seat) => !seat.minor && !seat.items.length);
    if (!missing.length) return seats;
    const guessed = await guessedClothes(
      chatId,
      chat,
      missing.map((seat) => ({ seatId: seat.seatId, name: seat.name, player: players.get(seat.seatId) })),
    );
    return seats.map((seat) => {
      if (seat.minor || seat.items.length) return seat;
      const items = guessed.get(seat.seatId);
      return items
        ? { ...seat, outfit: "From the chat", items }
        : { ...seat, outfit: "Everyday clothes", items: parseOutfit(EVERYDAY) };
    });
  }

  /** The image connection the Illustrator would use in this chat, else the chat's own, else the default for images. */
  async function imageConnection(metadata: Json): Promise<string | null> {
    const rows = (await engineCall("GET", "/api/connections")) as Json[];
    const usable = new Set(rows.filter((row) => row.provider === "image_generation").map((row) => text(row.id)));
    const agents = (await engineCall("GET", "/api/agents")) as Json[];
    const illustrator = agents.find((agent) => agent.type === "illustrator");
    const wanted = [
      metadata.illustratorImageConnectionId,
      record(illustrator?.settings).imageConnectionId,
      metadata.imageGenConnectionId,
      rows.find((row) => row.provider === "image_generation" && String(row.defaultForAgents) === "true")?.id,
    ];
    return wanted.map(text).find((id) => usable.has(id)) ?? null;
  }

  async function pictureStyle(metadata: Json): Promise<StyleProfile> {
    const settings = (await engineCall("GET", "/api/app-settings/ui")) as { value?: unknown } | null;
    const styles = record(record(settings?.value ?? settings).imageStyleProfiles);
    const profiles = (Array.isArray(styles.profiles) ? styles.profiles : []) as Json[];
    const id = text(metadata.imageStyleProfileId) || text(styles.defaultProfileId);
    const profile = profiles.find((candidate) => candidate.id === id) ?? {};
    // "Auto" holds an instruction for a model that writes prompts, not a style.
    return profile.baseStyle === "auto" ? { negativeTags: profile.negativeTags } : profile;
  }

  /**
   * Takes the chat's illustrating agents (the Illustrator, and any other whose id names it) off while a game runs, so
   * their pictures don't compete with the table's. Which ones were taken off is kept in the chat, so a game that was
   * abandoned leaves them to be put back when the next one ends.
   */
  /** The change pausing makes to this metadata: only the two keys it owns, or null when there is nothing to pause. */
  function pausedPatch(metadata: Json): Json | null {
    const active = strings(metadata.activeAgentIds);
    const paused = active.filter((id) => /illustrator/i.test(id));
    if (!paused.length) return null;
    return {
      activeAgentIds: active.filter((id) => !paused.includes(id)),
      [PAUSED_KEY]: [...new Set([...strings(metadata[PAUSED_KEY]), ...paused])],
    };
  }

  /** The change resuming makes: the paused agents back in the list, and the record of them gone. */
  function resumedPatch(metadata: Json): Json | null {
    if (!(PAUSED_KEY in metadata)) return null;
    const active = strings(metadata.activeAgentIds);
    const paused = strings(metadata[PAUSED_KEY]);
    return { activeAgentIds: [...active, ...paused.filter((id) => !active.includes(id))], [PAUSED_KEY]: undefined };
  }

  /**
   * Applies one of the patches above. Through the Engine's queued patch where it has one, so no other write to the chat
   * is lost; else read, change and write the whole metadata back.
   */
  async function changeAgents(chatId: string, change: (metadata: Json) => Json | null) {
    const { persistence } = runtime;
    if (persistence.patchChatMetadata) {
      await persistence.patchChatMetadata(chatId, (current) => change(record(current)) ?? {});
      return;
    }
    const chat = await persistence.getChat(chatId);
    if (!chat) return;
    const metadata = record(chat.metadata);
    const patch = change(metadata);
    if (!patch) return;
    const next: Json = { ...metadata, ...patch };
    for (const [key, value] of Object.entries(patch)) if (value === undefined) delete next[key];
    await persistence.updateChatMetadata({ chatId, metadata: next, updatedAt: new Date().toISOString() });
  }

  const pauseIllustrator = (chatId: string) => changeAgents(chatId, pausedPatch);

  /** Puts back the agents a game took off. */
  const resumeIllustrator = (chatId: string) => changeAgents(chatId, resumedPatch);

  /** The chats a picture is being drawn for, with how many are under way. */
  const drawing = new Map<string, number>();
  /** The last picture of each game, by `chatId:gameId`: the next one starts from it. */
  const lastPicture = new Map<string, { url: string; uncovered: boolean }>();

  /** What the picture of this table would be sent as, and whether the age rule keeps it covered. */
  async function tableScene(chat: ChatRecord, table: Table, winnerSeatIds: string[]) {
    const metadata = record(chat.metadata);
    const players = await playersIn(chat);
    const looks = new Map([...players].map(([id, player]) => [id, player.looks]));
    // Uncovered only when every seat, the persona's included, is a card that states an adult age.
    const uncovered = table.every((seat) => players.get(seat.seatId)?.adult === true);
    const scene = picturePrompt(
      { table, winnerSeatIds },
      looks,
      await pictureStyle(metadata).catch(() => ({})),
      uncovered,
    );
    return { ...scene, uncovered, players };
  }

  /**
   * Draws a table, keeps the picture in the chat's gallery and hangs it on `messageId`. `prompt` replaces the written
   * prompt; the negative prompt is always the scene's own. One failed try is retried before it counts.
   */
  async function paint(
    chatId: string,
    chat: ChatRecord,
    gameId: string,
    handNumber: number,
    table: Table,
    winnerSeatIds: string[],
    messageId: () => Promise<string>,
    edited?: string,
  ) {
    const images = runtime.integrations?.images;
    const connectionId = await imageConnection(record(chat.metadata));
    if (!images || !connectionId) return "none" as const;
    drawing.set(chatId, (drawing.get(chatId) ?? 0) + 1);
    try {
      const scene = await tableScene(chat, table, winnerSeatIds);
      // An edited prompt only where the picture may be uncovered anyway; a covered table keeps its own wording.
      const prompt = edited?.trim() && scene.uncovered ? edited.trim().slice(0, MAX_PROMPT_CHARS) : scene.prompt;
      const negativePrompt = scene.negativePrompt;
      // The game's last picture first, so the table and the faces carry over; then every seat's avatar, in table order.
      // A covered picture never starts from an uncovered one.
      const last = lastPicture.get(`${chatId}:${gameId}`);
      const previous = last && (scene.uncovered || !last.uncovered) ? last.url : null;
      const avatars = [
        ...(previous ? [previous] : []),
        ...table.flatMap((seat) => scene.players.get(seat.seatId)?.avatarPath ?? []),
      ].slice(0, MAX_REFERENCES);
      const referenceImages = (await Promise.all(avatars.map((url) => api.media.read(url).catch(() => null)))).flatMap(
        (picture) => (picture ? [`data:${picture.mimeType};base64,${base64Of(picture.bytes)}`] : []),
      );
      const request = {
        connectionId,
        name: NAME,
        appearance: prompt,
        purpose: "avatar",
        ...PICTURE,
        ...(referenceImages.length ? { referenceImages, preferReferenceOutfit: false } : {}),
        promptOverrides: [{ id: OVERRIDE_ID, prompt, negativePrompt }],
      };
      let painted: { image?: unknown; provider?: unknown; model?: unknown };
      try {
        painted = (await engineCall("POST", "/api/characters/avatar-generation", request)) as typeof painted;
      } catch {
        painted = (await engineCall("POST", "/api/characters/avatar-generation", request)) as typeof painted;
      }
      const picture = dataUrlParts(painted.image);
      if (!picture) throw new Error("The image connection returned no picture.");

      const ext = picture.type === "jpeg" ? "jpg" : picture.type;
      const filePath = images.save(chatId, picture.data, ext);
      const saved = await images.addToChatGallery?.({
        chatId,
        filePath,
        prompt,
        provider: text(painted.provider) || "image_generation",
        model: text(painted.model) || "unknown",
        ...PICTURE,
      });
      const filename = filePath.split("/").pop()!;
      const url = `/api/gallery/file/${encodeURIComponent(chatId)}/${encodeURIComponent(filename)}`;
      const target = await messageId();
      await engineCall("PATCH", `/api/chats/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(target)}/extra`, {
        attachments: [
          {
            type: "image",
            url,
            filename: `strip-poker-hand-${handNumber}.${ext}`,
            prompt,
            ...(saved ? { galleryId: saved.id } : {}),
          },
        ],
      });
      // An edited picture is for itself: the next one still starts from the table as the game drew it.
      if (prompt === scene.prompt) lastPicture.set(`${chatId}:${gameId}`, { url, uncovered: scene.uncovered });
      return "ready" as const;
    } finally {
      const left = (drawing.get(chatId) ?? 1) - 1;
      if (left > 0) drawing.set(chatId, left);
      else drawing.delete(chatId);
    }
  }

  /** The table as it stands in a view: what everyone has on (what is in the pot is still worn), and who is out. */
  const tableOf = (view: PokerPublicView): Table =>
    view.seats.map((seat) => ({
      seatId: seat.seatId,
      name: seat.displayName,
      chips: seat.stack,
      wearing: [...seat.wearing, ...seat.inPot],
      lost: seat.lost,
      out: seat.busted,
    }));

  async function liveView(chatId: string, chat: ChatRecord): Promise<PokerPublicView | null> {
    if (isRoleplay(chat)) {
      const state = await tables.load(chatId);
      return state && pokerEngine.publicView(state, humanSeatOf(chat));
    }
    const { view } = (await engineCall("GET", `/api/turn-games/${encodeURIComponent(chatId)}/state`)) as {
      view: PokerPublicView | null;
    };
    return view?.gameType === "strip-poker" ? view : null;
  }

  /** Whether a hand's own picture is drawn without being asked for. */
  const drawsHand = (view: PokerPublicView, outcome: StripHandOutcome) => {
    // A game dealt before 1.2.0 has no setting: it drew every hand.
    const when = view.config.drawWhen ?? "every_hand";
    return when === "every_hand" || (when === "clothes_off" && outcome.lost.some((loss) => loss.items.length > 0));
  };

  async function postReactions(chatId: string, view: PokerPublicView, outcome: StripHandOutcome, chat: ChatRecord) {
    const players = await playersIn(chat);
    const speakers = new Set(
      view.config.reactWho === "winners_losers"
        ? [...outcome.winnerSeatIds, ...outcome.lost.filter((loss) => loss.items.length).map((loss) => loss.seatId)]
        : outcome.table.map((seat) => seat.seatId),
    );
    if (view.dealerCharacterId && view.config.reactWho !== "winners_losers") speakers.add(view.dealerCharacterId);
    const reacting = chat.characterIds.filter((id) => speakers.has(id)).flatMap((id) => players.get(id) ?? []);
    if (!reacting.length) return;

    const scene = await talkScene(chatId, chat, view, players);
    await postLines(chatId, chat, await writeLines(chat, reactionMessages(outcome, reacting, scene), reacting, MAX_BOTS + 1));
  }

  /** What each game's players had seen happen when they last talked, by `chatId:gameId`. */
  const talkedAt = new Map<string, PokerPublicView["recentLog"]>();
  /** The talk being written for a chat, so a second request waits for it instead of starting another. */
  const talking = new Map<string, Promise<boolean>>();
  /** The move being chosen in a chat. */
  const moving = new Map<string, Promise<PokerState | null>>();

  /** One request at a time per chat; another one meanwhile gets the same answer. */
  function shared<T>(running: Map<string, Promise<T>>, chatId: string, work: () => Promise<T>): Promise<T> {
    const known = running.get(chatId);
    if (known) return known;
    const next = work().finally(() => running.delete(chatId));
    running.set(chatId, next);
    return next;
  }

  /** The talk of the moment, when enough has happened since the last. Answers whether anything was said. */
  async function talkNow(chatId: string, chat: ChatRecord): Promise<boolean> {
    const view = await liveView(chatId, chat);
    if (!view || view.status !== "active") return false;
    const key = `${chatId}:${view.config.gameId}`;
    const events = newEvents(talkedAt.get(key) ?? [], view.recentLog);
    // Only this hand's moves: what came before it has had its reactions.
    const now = events.slice(events.map((event) => event.type).lastIndexOf("hand_start") + 1);
    if (!worthTalking(now, view.config.tableTalk ?? "natural", view.dealerCharacterId !== null)) return false;
    talkedAt.set(key, view.recentLog);
    const players = await playersIn(chat);
    if (view.seats.some((seat) => players.get(seat.seatId)?.minor)) return false;
    // A character who deals without playing is at the table too.
    const present = new Set(view.seats.map((seat) => seat.seatId)).add(view.dealerCharacterId ?? "");
    const speaking = chat.characterIds.filter((id) => present.has(id)).flatMap((id) => players.get(id) ?? []);
    const scene = await talkScene(chatId, chat, view, players);
    const lines = await writeLines(chat, talkMessages(view, now, speaking, scene), speaking, TALK_LINES);
    // The user may have played on meanwhile. Talk about a hand that is over comes too late.
    const current = await liveView(chatId, chat);
    if (current?.status !== "active" || current.handNumber !== view.handNumber || current.config.gameId !== view.config.gameId) return false;
    await postLines(chatId, chat, lines);
    return lines.length > 0;
  }

  /** Plays the character whose turn it is at a roleplay's table. */
  async function playBot(chatId: string, chat: ChatRecord): Promise<PokerState | null> {
    const human = humanSeatOf(chat);
    const state = await tables.load(chatId);
    const seatId = state && pokerEngine.currentSeat(state);
    if (!state || !seatId || seatId === human) return state;
    const players = await playersIn(chat);
    let parsed: unknown = null;
    try {
      const model = await voiceModel(chat);
      const { content } = await model.chatComplete(
        moveMessages(state, seatId, players.get(seatId), await recentTalk(chatId, chat, players, 8)),
        { temperature: 0.6, maxTokens: 2048, signal: AbortSignal.timeout(REACTION_TIMEOUT_MS) },
      );
      parsed = runtime.json.parseJsonish(content ?? "");
    } catch (error) {
      runtime.logger.warn(error, "[strip-poker] no move from %s; playing a safe one", seatId);
    }
    return tables.change(chatId, async () => {
      // Closed or dealt anew while the model was thinking.
      if ((await tables.load(chatId)) !== state) return tables.load(chatId);
      const next = applyBotMove(state, seatId, parsed);
      await tables.save(chatId, next);
      return next;
    });
  }

  /** The Roleplay chat, or the answer that refuses the request. */
  async function roleplayChat(chatId: string): Promise<{ chat: ChatRecord } | { refused: Response }> {
    const chat = await runtime.persistence.getChat(chatId);
    if (!chat) return { refused: reply(404, { error: "Chat not found." }) };
    if (!isRoleplay(chat)) return { refused: reply(400, { error: "This table is for Roleplay chats." }) };
    return { chat };
  }

  function followHand(chatId: string, key: string, view: PokerPublicView, outcome: StripHandOutcome, chat: ChatRecord): FollowUp {
    // In a roleplay the result is narration, never a character's own words.
    const teller = isRoleplay(chat) ? "narrator" : "assistant";
    const dealer =
      !isRoleplay(chat) && view.dealerCharacterId && chat.characterIds.includes(view.dealerCharacterId) ? view.dealerCharacterId : null;
    const posted = runtime.persistence
      .appendMessages(chatId, [
        {
          role: teller,
          characterId: dealer,
          content: isRoleplay(chat) ? outcomeLine(outcome) : outcomeText(outcome, view.config.chipMode === "none"),
          extra: { stripPokerHand: key },
        },
      ])
      .then(([message]) => message!.id);
    if (outcome.gameOver) {
      posted
        .then(() => resumeIllustrator(chatId))
        .catch((error) => runtime.logger.warn(error, "[strip-poker] could not put the Illustrator back"));
    }
    // Neither may stop the game: a failure is logged and the next hand goes on.
    const reactions = posted
      .then(() => postReactions(chatId, view, outcome, chat))
      .catch((error) => runtime.logger.warn(error, "[strip-poker] no reactions to hand %d", outcome.handNumber));
    const draw = (messageId: () => Promise<string>) =>
      paint(chatId, chat, view.config.gameId, outcome.handNumber, outcome.table, outcome.winnerSeatIds, messageId);
    return {
      posted,
      reactions,
      // The last hand's picture goes on the recap that follows the reactions: the game's one final picture.
      picture: (outcome.gameOver
        ? reactions
            .then(() =>
              runtime.persistence.appendMessages(chatId, [
                { role: teller, characterId: dealer, content: recapText(outcome), extra: { stripPokerRecap: view.config.gameId } },
              ]),
            )
            .then(([recap]) => (view.config.drawWhen === "manual" ? ("none" as const) : draw(async () => recap!.id)))
        : posted.then((messageId) => (drawsHand(view, outcome) ? draw(async () => messageId) : ("none" as const)))
      )
        .catch((error) => {
          runtime.logger.warn(error, "[strip-poker] no picture for hand %d", outcome.handNumber);
          return "failed" as const;
        }),
    };
  }

  const cleanups: Cleanup[] = [];
  try {
    cleanups.push(api.registerTurnGameEngine(pokerEngine));
    cleanups.push(
      api.registerConversationCommand({
        commandType: "strip-poker",
        tags: ["strip-poker"],
        // A character's [strip-poker] tag skips the setup screen, so the clothes come straight from the Wardrobe.
        async startConfig({ chatId, botCharacterIds, humanSeatId }) {
          const chat = await runtime.persistence.getChat(chatId);
          if (!chat) return null;
          const seats = (await seatsFor(chatId, chat)).filter((seat) => !seat.minor);
          const bots = botCharacterIds.filter((id) => seats.some((seat) => seat.seatId === id)).slice(0, MAX_BOTS);
          if (!bots.length || !seats.some((seat) => seat.seatId === humanSeatId)) return null;
          const clothing = Object.fromEntries(seats.map((seat) => [seat.seatId, seat.items]));
          const seatNames = Object.fromEntries(seats.map((seat) => [seat.seatId, seat.name]));
          await pauseIllustrator(chatId).catch((error) => runtime.logger.warn(error, "[strip-poker] could not pause the Illustrator"));
          return { config: { chipMode: "normal", clothing, seatNames, gameId: crypto.randomUUID() }, botCharacterIds: bots };
        },
      }),
    );
    // Conversation replies hear of the game from the Engine; a roleplay's hear of it from here.
    cleanups.push(
      api.registerPromptContext(async ({ chatId, mode, targetCharacterIds = [] }) => {
        if (mode !== "roleplay") return null;
        const state = await tables.load(chatId);
        return state && tableContext(state, targetCharacterIds.length === 1 ? targetCharacterIds[0]! : null);
      }),
    );
    cleanups.push(
      await api.registerRoutes(
        [
          {
            // The table talk of the moment. The board asks after each turn; most of the time nobody has much to say.
            method: "POST",
            path: "/:chatId/talk",
            async handler(_request, { params }) {
              const { chatId = "" } = params;
              const chat = await runtime.persistence.getChat(chatId);
              if (!chat) return reply(404, { error: "Chat not found." });
              if (app.activeGenerations?.has(chatId)) return { posted: false };
              const posted = await shared(talking, chatId, () => talkNow(chatId, chat)).catch((error) => {
                runtime.logger.warn(error, "[strip-poker] no table talk");
                return false;
              });
              return { posted };
            },
          },
          {
            method: "GET",
            path: "/:chatId/table/state",
            async handler(_request, { params }) {
              const found = await roleplayChat(params.chatId ?? "");
              return "refused" in found ? found.refused : { view: await liveView(params.chatId!, found.chat) };
            },
          },
          {
            method: "POST",
            path: "/:chatId/table/start",
            async handler(_request, { params, body }) {
              const { chatId = "" } = params;
              const found = await roleplayChat(chatId);
              if ("refused" in found) return found.refused;
              const { chat } = found;
              const wanted = strings(record(body).botCharacterIds);
              const bots = chat.characterIds.filter((id) => wanted.includes(id)).slice(0, MAX_BOTS);
              if (!bots.length) return reply(400, { error: "Strip Poker needs at least one character at the table." });
              const human = humanSeatOf(chat);
              const players = await playersIn(chat);
              if ([human, ...bots].some((id) => players.get(id)?.minor)) {
                return reply(403, { error: "A player's card gives an age under 18." });
              }
              const seats = [human, ...bots].map((seatId) => ({
                seatId,
                kind: seatId === human ? ("human" as const) : ("bot" as const),
                displayName: players.get(seatId)?.name ?? "Player",
              }));
              let state: PokerState;
              try {
                const config = pokerEngine.normalizeConfig(record(body).config);
                state = pokerEngine.setup(config, seats, Math.floor(Math.random() * 0x7fffffff));
              } catch (error) {
                return reply(400, { error: error instanceof Error ? error.message : "The game could not be set up." });
              }
              await tables.change(chatId, () => tables.save(chatId, state));
              await pauseIllustrator(chatId).catch((error) => runtime.logger.warn(error, "[strip-poker] could not pause the Illustrator"));
              return { ok: true, view: pokerEngine.publicView(state, human) };
            },
          },
          {
            method: "POST",
            path: "/:chatId/table/move",
            async handler(_request, { params, body }) {
              const { chatId = "" } = params;
              const found = await roleplayChat(chatId);
              if ("refused" in found) return found.refused;
              const human = humanSeatOf(found.chat);
              return tables.change(chatId, async () => {
                const state = await tables.load(chatId);
                if (!state) return reply(404, { error: "No game at this table." });
                const move = record(record(body).move) as unknown as Parameters<typeof pokerEngine.applyMove>[2];
                const result = pokerEngine.applyMove(state, human, move);
                if (!result.ok) {
                  return reply(409, { error: result.error, legalMoves: result.legalMoves, view: pokerEngine.publicView(state, human) });
                }
                const next = result.state;
                await tables.save(chatId, next);
                return { ok: true, view: pokerEngine.publicView(next, human) };
              });
            },
          },
          {
            // Plays one character's turn and answers with the table after it. The board asks again while it is a character's turn.
            method: "POST",
            path: "/:chatId/table/bot",
            async handler(_request, { params }) {
              const { chatId = "" } = params;
              const found = await roleplayChat(chatId);
              if ("refused" in found) return found.refused;
              const state = await shared(moving, chatId, () => playBot(chatId, found.chat));
              return { view: state && pokerEngine.publicView(state, humanSeatOf(found.chat)) };
            },
          },
          {
            method: "POST",
            path: "/:chatId/table/resign",
            async handler(_request, { params }) {
              const { chatId = "" } = params;
              const found = await roleplayChat(chatId);
              if ("refused" in found) return found.refused;
              await tables.change(chatId, () => tables.save(chatId, null));
              await resumeIllustrator(chatId).catch((error) => runtime.logger.warn(error, "[strip-poker] could not put the Illustrator back"));
              return { ok: true };
            },
          },
          {
            method: "GET",
            path: "/:chatId/seats",
            async handler(_request, { params }) {
              const chat = await runtime.persistence.getChat(params.chatId ?? "");
              return chat ? { seats: await seatsFor(params.chatId!, chat) } : reply(404, { error: "Chat not found." });
            },
          },
          {
            // Answers once the outcome message is in the chat. The rest goes on by itself; /wait tells when it is done.
            method: "POST",
            path: "/:chatId/hands/:hand",
            async handler(_request, { params }) {
              const { chatId = "", hand = "" } = params;
              const chat = await runtime.persistence.getChat(chatId);
              if (!chat) return reply(404, { error: "Chat not found." });
              // The bot loop reads and writes this game while it runs.
              if (app.activeGenerations?.has(chatId)) return reply(409, { error: "The table is still playing." });
              const view = await liveView(chatId, chat);
              const outcome = view?.lastOutcome;
              if (!view || !outcome || String(outcome.handNumber) !== hand) return reply(404, { error: "That hand is not over." });
              const players = await playersIn(chat);
              if (outcome.table.some((seat) => players.get(seat.seatId)?.minor)) {
                return reply(403, { error: "A player's card gives an age under 18." });
              }

              const key = `${view.config.gameId}:${hand}`;
              let follow = followUps.get(`${chatId}:${key}`);
              if (!follow) {
                const messages = await runtime.persistence.listMessages(chatId);
                // Posted before the server restarted.
                if (messages.some((message) => record(message.extra).stripPokerHand === key)) return { posted: false };
                // A second request may have come in while this one read the chat.
                follow = followUps.get(`${chatId}:${key}`) ?? followHand(chatId, key, view, outcome, chat);
                followUps.set(`${chatId}:${key}`, follow);
                // Nothing was posted, so the board may ask again.
                follow.posted.catch(() => followUps.delete(`${chatId}:${key}`));
              }
              await follow.posted;
              return { posted: true };
            },
          },
          {
            // Writes an age into the card's own age field, from the setup screen's blanket marker.
            method: "POST",
            path: "/:chatId/seats/:seatId/age",
            async handler(_request, { params, body }) {
              const chat = await runtime.persistence.getChat(params.chatId ?? "");
              if (!chat) return reply(404, { error: "Chat not found." });
              const age = record(body).age;
              if (typeof age !== "number" || !Number.isInteger(age) || age < ADULT_AGE || age > 120) {
                return reply(400, { error: "An age is a whole number from 18 to 120." });
              }
              const player = (await playersIn(chat)).get(params.seatId ?? "");
              if (!player) return reply(404, { error: "Nobody sits there." });
              // A card that gives an age under 18 keeps it: this box is for cards that state none.
              if (player.minor) return reply(403, { error: "This card gives an age under 18." });
              // Personas and characters are both cards, saved through the one card route.
              const [row] = [
                ...(await runtime.resources.getCharacters([player.id]).catch(() => [])),
                ...(await runtime.resources.listPersonas([player.id]).catch(() => [])),
              ];
              if (!row) return reply(404, { error: "The card is gone." });
              const extensions = record(record(row.data).extensions);
              await engineCall("PATCH", `/api/characters/${encodeURIComponent(player.id)}`, {
                data: { extensions: { ...extensions, age } },
              });
              return { ok: true };
            },
          },
          {
            method: "POST",
            path: "/:chatId/game/:moment",
            async handler(_request, { params }) {
              const { chatId = "", moment } = params;
              if (moment !== "start" && moment !== "end") return reply(404, { error: "Unknown moment." });
              if (!(await runtime.persistence.getChat(chatId))) return reply(404, { error: "Chat not found." });
              await (moment === "start" ? pauseIllustrator(chatId) : resumeIllustrator(chatId));
              return { ok: true };
            },
          },
          {
            method: "GET",
            path: "/:chatId/picture/status",
            handler: (_request, { params }) => ({ drawing: drawing.has(params.chatId ?? "") }),
          },
          {
            // The prompt the next picture of this table would be sent with, for the board to show and edit.
            method: "GET",
            path: "/:chatId/picture/prompt",
            async handler(_request, { params }) {
              const chat = await runtime.persistence.getChat(params.chatId ?? "");
              if (!chat) return reply(404, { error: "Chat not found." });
              const view = await liveView(params.chatId!, chat);
              if (!view) return reply(404, { error: "No game at this table." });
              const outcome = view.status !== "active" ? view.lastOutcome : null;
              const table = outcome ? outcome.table : tableOf(view);
              const scene = await tableScene(chat, table, outcome ? outcome.winnerSeatIds : []);
              if (table.some((seat) => scene.players.get(seat.seatId)?.minor)) {
                return reply(403, { error: "A player's card gives an age under 18." });
              }
              return { prompt: scene.prompt, guarded: !scene.uncovered };
            },
          },
          {
            // A picture on request: of a finished hand (onto its outcome message), else of the table right now.
            method: "POST",
            path: "/:chatId/picture",
            async handler(_request, { params, body }) {
              const chatId = params.chatId ?? "";
              const chat = await runtime.persistence.getChat(chatId);
              if (!chat) return reply(404, { error: "Chat not found." });
              if (app.activeGenerations?.has(chatId)) return reply(409, { error: "The table is still playing." });
              const view = await liveView(chatId, chat);
              if (!view) return reply(404, { error: "No game at this table." });
              const { prompt, hand } = record(body);
              const outcome = hand !== undefined && view.lastOutcome?.handNumber === Number(hand) ? view.lastOutcome : null;
              if (hand !== undefined && !outcome) return reply(404, { error: "That hand is not the last one played." });
              // Between hands the picture is of the hand just played, as the prompt route shows it.
              const shown = outcome ?? (view.status !== "active" ? view.lastOutcome : null);
              const table = shown ? shown.table : tableOf(view);
              const players = await playersIn(chat);
              if (table.some((seat) => players.get(seat.seatId)?.minor)) {
                return reply(403, { error: "A player's card gives an age under 18." });
              }
              if (typeof prompt === "string" && prompt.trim()) {
                const scene = await tableScene(chat, table, shown?.winnerSeatIds ?? []);
                if (!scene.uncovered) {
                  return reply(403, { error: "Every card at the table needs a stated age of 18 or over before the prompt can be edited." });
                }
              }
              const gameId = view.config.gameId;
              const key = `${gameId}:${outcome?.handNumber}`;
              const messageId = outcome
                ? async () => {
                    const posted = followUps.get(`${chatId}:${key}`)?.posted;
                    if (posted && !outcome.gameOver) return posted;
                    const messages = await runtime.persistence.listMessages(chatId);
                    // The game's last picture lives on its recap.
                    const recap = outcome.gameOver
                      ? messages.find((message) => record(message.extra).stripPokerRecap === gameId)
                      : undefined;
                    if (recap) return recap.id;
                    const found = messages.find((message) => record(message.extra).stripPokerHand === key);
                    if (!found) throw new Error("The hand's outcome message is gone.");
                    return found.id;
                  }
                : async () => {
                    const [message] = await runtime.persistence.appendMessages(chatId, [
                      {
                        role: isRoleplay(chat) ? ("narrator" as const) : ("assistant" as const),
                        characterId: null,
                        content: `**Strip Poker** — the table, hand ${view.handNumber}.`,
                        extra: { stripPokerPicture: gameId },
                      },
                    ]);
                    return message!.id;
                  };
              try {
                const picture = await paint(
                  chatId,
                  chat,
                  gameId,
                  outcome?.handNumber ?? view.handNumber ?? 0,
                  table,
                  shown?.winnerSeatIds ?? [],
                  messageId,
                  typeof prompt === "string" ? prompt : undefined,
                );
                return { picture };
              } catch (error) {
                runtime.logger.warn(error, "[strip-poker] no picture on request");
                return { picture: "failed" };
              }
            },
          },
          {
            method: "GET",
            path: "/:chatId/hands/:gameId/:hand/:part",
            async handler(_request, { params }) {
              const follow = followUps.get(`${params.chatId}:${params.gameId}:${params.hand}`);
              if (params.part === "reactions") await follow?.reactions;
              return { picture: params.part === "picture" ? ((await follow?.picture) ?? "none") : null };
            },
          },
        ],
        { prefix: "/api/strip-poker" },
      ),
    );
  } catch (error) {
    for (const cleanup of cleanups.reverse()) await cleanup();
    throw error;
  }
  return async () => {
    for (const cleanup of cleanups.reverse()) await cleanup();
  };
}

export async function selfCheck() {
  const config = pokerEngine.normalizeConfig({ chipMode: "none", clothing: { a: ["hat"], b: ["hat"] } });
  const seats = ["a", "b"].map((seatId) => ({ seatId, kind: "bot" as const, displayName: seatId }));
  if (pokerEngine.setup(config, seats, 1).status !== "active") throw new Error("Strip Poker could not deal a hand");
}
