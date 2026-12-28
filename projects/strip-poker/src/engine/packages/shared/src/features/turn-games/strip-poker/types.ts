// Strip Poker (No-Limit Texas Hold'em with clothing as a stake) — State, Moves, Config
// Copied from Poker 1.0.10 and kept under Poker's own names, so upstream fixes merge (see the project README).

import { z } from "zod";
import type { GameEvent } from "../engine.types.js";
import type { Card } from "./deck.js";

// Config

/** `normal`: Poker's starting stack. `short`: a stack counted in big blinds. `none`: clothing is the only stake. */
export type ChipMode = "normal" | "short" | "none";
/** When the table is drawn on its own: every hand, a hand that took clothes off, the end of the game, or never. */
export type DrawWhen = "every_hand" | "clothes_off" | "game_end" | "manual";
/** Who reacts after a hand: every character at the table, or only the hand's winners and losers. */
export type ReactWho = "everyone" | "winners_losers";
/** How much the characters talk while a hand is played: at its big moments, more often, or not until it is over. */
export type TableTalk = "natural" | "chatty" | "quiet";
const DRAW_WHEN: readonly DrawWhen[] = ["every_hand", "clothes_off", "game_end", "manual"];
const REACT_WHO: readonly ReactWho[] = ["everyone", "winners_losers"];
const TABLE_TALK: readonly TableTalk[] = ["natural", "chatty", "quiet"];
export const MAX_SEAT_NAME_CHARS = 60;

export interface PokerConfig {
  chipMode: ChipMode;
  /** `short` only: the starting stack, in big blinds. */
  shortStackBigBlinds: number;
  /** What one article of clothing counts for, in chips. Fixed for the session, even when the blinds rise. */
  itemValue: number;
  /** What each seat starts in, by seat id. Items are put up in list order. */
  clothing: Record<string, string[]>;
  /** Tells one game's hands from another's, so each hand's outcome is posted to the chat once. */
  gameId: string;
  /** Chips each seat starts (and re-buys, if ever added) with. */
  startingStack: number;
  /**
   * The small blind. The big blind is ALWAYS 2x this value — derived at setup
   * time (`state.blinds.bigBlind`), never stored in config, so the two can
   * never drift apart.
   */
  smallBlind: number;
  /** Blinds double after every N completed hands. 0 disables escalation. */
  blindIncreaseEveryHands: number;
  /** Session ends after this many completed hands (chip leader wins). 0 = unlimited. */
  handLimit: number;
  /**
   * The character who deals, or null for a silent "house" dealer. For the talk only (talk.ts): it never affects
   * dealing, shuffling or any rule.
   */
  dealerCharacterId: string | null;
  /** Names that replace the seats' own, by seat id (the persona's card name, where the Engine only says "You"). */
  seatNames: Record<string, string>;
  drawWhen: DrawWhen;
  reactWho: ReactWho;
  tableTalk: TableTalk;
}

export const pokerConfigSchema = z.object({
  chipMode: z.enum(["normal", "short", "none"]),
  shortStackBigBlinds: z.number(),
  itemValue: z.number(),
  clothing: z.record(z.string(), z.array(z.string())),
  gameId: z.string(),
  startingStack: z.number(),
  smallBlind: z.number(),
  blindIncreaseEveryHands: z.number(),
  handLimit: z.number(),
  dealerCharacterId: z.string().nullable(),
  seatNames: z.record(z.string(), z.string()),
  drawWhen: z.enum(["every_hand", "clothes_off", "game_end", "manual"]),
  reactWho: z.enum(["everyone", "winners_losers"]),
  // Left out by a page still open from before 1.3.0.
  tableTalk: z.enum(["natural", "chatty", "quiet"]).optional(),
});

/** An article's default worth, in big blinds. */
export const DEFAULT_ITEM_BIG_BLINDS = 5;
export const MAX_CLOTHING_ITEMS = 30;
export const MAX_CLOTHING_ITEM_CHARS = 80;

/** Trimmed, non-empty, bounded item names per seat. Anything that is not a list of strings is dropped. */
export function cleanClothing(raw: unknown): Record<string, string[]> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw).flatMap(([seatId, items]) =>
      Array.isArray(items)
        ? [
            [
              seatId,
              items
                .filter((item): item is string => typeof item === "string")
                .map((item) => item.replace(/\s+/g, " ").trim().slice(0, MAX_CLOTHING_ITEM_CHARS))
                .filter(Boolean)
                .slice(0, MAX_CLOTHING_ITEMS),
            ],
          ]
        : [],
    ),
  );
}

/** Trimmed, non-empty, bounded names by seat id. */
function cleanSeatNames(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw).flatMap(([seatId, name]) => {
      const clean = typeof name === "string" ? name.replace(/\s+/g, " ").trim().slice(0, MAX_SEAT_NAME_CHARS) : "";
      return clean ? [[seatId, clean]] : [];
    }),
  );
}

export const DEFAULT_POKER_CONFIG: PokerConfig = {
  chipMode: "normal",
  shortStackBigBlinds: 20,
  itemValue: 20 * DEFAULT_ITEM_BIG_BLINDS,
  clothing: {},
  gameId: "game",
  startingStack: 1000,
  smallBlind: 10,
  blindIncreaseEveryHands: 0,
  handLimit: 0,
  dealerCharacterId: null,
  seatNames: {},
  drawWhen: "every_hand",
  reactWho: "everyone",
  tableTalk: "natural",
};

/** Integer-clamp a raw config into house-rule bounds. `smallBlind`'s ceiling depends
 * on the (already-clamped) `startingStack`, so the two fields must be clamped in order. */
export function clampPokerConfig(raw: Partial<PokerConfig> | Record<string, unknown> | null | undefined): PokerConfig {
  const r = (raw ?? {}) as Partial<PokerConfig>;
  const intOr = (v: unknown, fallback: number): number => {
    const n = typeof v === "number" && Number.isFinite(v) ? Math.floor(v) : fallback;
    return n;
  };
  const clamp = (n: number, min: number, max: number): number => Math.min(max, Math.max(min, n));

  const chipMode: ChipMode = r.chipMode === "short" || r.chipMode === "none" ? r.chipMode : "normal";
  const shortStackBigBlinds = clamp(intOr(r.shortStackBigBlinds, DEFAULT_POKER_CONFIG.shortStackBigBlinds), 2, 500);
  const normalStack = clamp(intOr(r.startingStack, DEFAULT_POKER_CONFIG.startingStack), 100, 1_000_000);
  // Only the normal stack bounds the blinds: a short stack is counted in them, and with no chips none are posted.
  const maxSmallBlind = chipMode === "normal" ? Math.max(1, Math.floor(normalStack / 4)) : 1000;
  const smallBlind = clamp(intOr(r.smallBlind, DEFAULT_POKER_CONFIG.smallBlind), 1, maxSmallBlind);
  const startingStack = chipMode === "none" ? 0 : chipMode === "short" ? shortStackBigBlinds * smallBlind * 2 : normalStack;
  // Without chips an article is the unit every bet is counted in.
  const itemValue = chipMode === "none" ? 1 : clamp(intOr(r.itemValue, smallBlind * 2 * DEFAULT_ITEM_BIG_BLINDS), 1, 1_000_000);
  const blindIncreaseEveryHands = Math.max(0, intOr(r.blindIncreaseEveryHands, DEFAULT_POKER_CONFIG.blindIncreaseEveryHands));
  const handLimit = Math.max(0, intOr(r.handLimit, DEFAULT_POKER_CONFIG.handLimit));
  const dealerCharacterId = typeof r.dealerCharacterId === "string" && r.dealerCharacterId.trim() ? r.dealerCharacterId : null;

  return {
    chipMode,
    shortStackBigBlinds,
    itemValue,
    clothing: cleanClothing(r.clothing),
    gameId: typeof r.gameId === "string" && /^[\w-]{1,80}$/.test(r.gameId) ? r.gameId : "game",
    startingStack,
    smallBlind,
    blindIncreaseEveryHands,
    handLimit,
    dealerCharacterId,
    seatNames: cleanSeatNames(r.seatNames),
    drawWhen: DRAW_WHEN.includes(r.drawWhen as DrawWhen) ? (r.drawWhen as DrawWhen) : DEFAULT_POKER_CONFIG.drawWhen,
    reactWho: REACT_WHO.includes(r.reactWho as ReactWho) ? (r.reactWho as ReactWho) : DEFAULT_POKER_CONFIG.reactWho,
    tableTalk: TABLE_TALK.includes(r.tableTalk as TableTalk) ? (r.tableTalk as TableTalk) : DEFAULT_POKER_CONFIG.tableTalk,
  };
}

export const POKER_MIN_PLAYERS = 2;
export const POKER_MAX_PLAYERS = 8;
export const POKER_LOG_CAP = 30;

// Moves

export type PokerMove =
  | { type: "fold" }
  | { type: "check" }
  | { type: "call" }
  /** `amount` is the chips put in (this street's bet total, since currentBets[seat] was 0). */
  | { type: "bet"; amount: number }
  /** `toAmount` is the TOTAL this street's bet becomes (not the increment). */
  | { type: "raise"; toAmount: number }
  /** Push the entire remaining stack in — resolves to a bet/raise/call for the full stack. */
  | { type: "all_in" }
  /** Human-only pacing move: legal only in `hand_over`, only for the seat `currentSeat` points to. */
  | { type: "next_hand" };

export const pokerMoveSchema: z.ZodType<PokerMove> = z.discriminatedUnion("type", [
  z.object({ type: z.literal("fold") }),
  z.object({ type: z.literal("check") }),
  z.object({ type: z.literal("call") }),
  z.object({ type: z.literal("bet"), amount: z.number() }),
  z.object({ type: z.literal("raise"), toAmount: z.number() }),
  z.object({ type: z.literal("all_in") }),
  z.object({ type: z.literal("next_hand") }),
]);

// State

export type PokerStatus = "active" | "hand_over" | "finished";
export type PokerStreet = "preflop" | "flop" | "turn" | "river";

export interface ClothingItem {
  name: string;
  /** `worn`: on the player. `pot`: put up this hand. `lost`: off for the rest of the game. */
  state: "worn" | "pot" | "lost";
}

export interface PokerPotAward {
  seatId: string;
  /** The share's full value: chips plus the clothing counted in the pot. */
  amount: number;
  /** The chips actually paid. Clothing is never paid out as chips. */
  chips: number;
  /** A bet nobody covered, coming back to its owner. Not a pot won. */
  uncalled: boolean;
  /** "main pot" / "side pot 1" / "side pot 2" ... */
  label: string;
}

export interface PokerReveal {
  seatId: string;
  holeCards: Card[];
  /** e.g. "Full house, kings over nines". */
  label: string;
  /** The best 5 cards used, as compact codes (e.g. ["Kh","Kc","Kd","9s","9h"]). */
  bestFiveCodes: string[];
}

/** Outcome of the last completed hand — drives the board recap and dealer narration. */
export interface PokerHandResults {
  potAwards: PokerPotAward[];
  /** Every non-folded seat at showdown. Empty when the hand ended by everyone-folds
   * (no reveal happens in that case — the last seat standing wins uncontested). */
  reveals: PokerReveal[];
}

/** A finished hand as the chat hears about it. It stays until the next hand ends. */
export interface StripHandOutcome {
  handNumber: number;
  /** Seats that won a pot (more than one on a tie or with side pots). */
  winnerSeatIds: string[];
  awards: PokerPotAward[];
  byFold: boolean;
  /** The winning cards' name, when there was a showdown. */
  winningHand: string | null;
  lost: Array<{ seatId: string; items: string[] }>;
  /** Items put up and won back. */
  kept: Array<{ seatId: string; items: string[] }>;
  /** Seats that this hand put out of the game. */
  outSeatIds: string[];
  /** Everyone as they stand after the hand, in table order. */
  table: Array<{ seatId: string; name: string; chips: number; wearing: string[]; lost: string[]; out: boolean }>;
  gameOver: boolean;
  gameWinnerSeatId: string | null;
  // The next three are missing from a hand that ended before 1.3.0.
  /** How the hand went, move by move. */
  play?: string[];
  /** The hands shown at the showdown. */
  shown?: Array<{ seatId: string; label: string }>;
  /** How many hands in a row each seat has now lost clothing. */
  losingRun?: Record<string, number>;
}

export interface PokerState {
  config: PokerConfig;
  /** Seeded RNG root. Each hand's deck is `deterministicShuffle(buildDeck(), seed, handNumber)`
   * — reproducible and rewind-safe without persisting the deck itself. */
  seed: number;
  seats: Array<{ seatId: string; displayName: string; kind: "human" | "bot" }>;
  /** Table seating order (fixed for the session). Framework-compatibility name: the
   * bot runner and context builder duck-type on this exact field name. */
  seatOrder: string[];
  /** Framework-compatibility name: duck-typed by the bot runner / context builder. */
  seatNames: Record<string, string>;
  stacks: Record<string, number>;
  /** Each seat's clothing, in the order it is put up. */
  clothing: Record<string, ClothingItem[]>;
  status: PokerStatus;
  /** 1-based. */
  handNumber: number;
  buttonSeatId: string;
  /** Current blinds (may have escalated from config via `blindIncreaseEveryHands`). */
  blinds: { smallBlind: number; bigBlind: number };

  // per-hand fields (reset by setup / dealNewHand)
  holeCards: Record<string, Card[]>;
  community: Card[];
  street: PokerStreet;
  /** Cards consumed so far from this hand's derived deck (see `seed` above). */
  deckCursor: number;

  // betting (per-street unless noted)
  /** This street's bet-so-far per seat. Reset to {} at the start of each street. */
  currentBets: Record<string, number>;
  /** This HAND's total committed per seat (all streets) — the source for side-pot math. */
  committedTotal: Record<string, number>;
  /** The chips (never clothing) in `committedTotal`, per seat: what the pot can really pay. */
  chipsIn: Record<string, number>;
  /** Clothing value in the pot beyond the seat's bets. It covers the seat's next bets this hand first. */
  credit: Record<string, number>;
  betToMatch: number;
  /** Size of the last FULL raise this street (bigBlind at the start of every street). */
  lastRaiseSize: number;
  currentSeatId: string | null;
  /**
   * Seats that have acted (check/call/bet/raise/fold/all-in) since the last FULL
   * bet/raise this street. Cleared and reseeded with just the aggressor on every
   * FULL bet/raise; deliberately NOT cleared by an incomplete (short all-in) raise
   * — that's what stops an incomplete raise from reopening full raising rights for
   * seats that already acted (see `engine.ts`'s raise handler). The betting round
   * closes once every seat still in the hand and not all-in is BOTH in this set
   * AND has `currentBets[seat] === betToMatch`. Starting a street (or the blinds
   * at hand setup) does NOT put anyone in this set — that's what gives the big
   * blind its preflop option even when everyone else has limped to it.
   */
  actedSeatIds: string[];
  foldedSeatIds: string[];
  allInSeatIds: string[];
  /** Seats out of future hands (busted to 0 chips). */
  bustedSeatIds: string[];
  handsCompleted: number;
  winnerSeatId: string | null;
  /** The last completed hand's outcome, for the board recap. Null before the first hand ends. */
  handResults: PokerHandResults | null;
  lastOutcome: StripHandOutcome | null;
  lastAction: { seatId: string; summary: string } | null;
  /** Capped ring buffer of recent events (newest last) for the board log. */
  log: GameEvent[];
}

// Public (per-viewer) view rendered by the client board

export interface PokerPublicSeat {
  seatId: string;
  displayName: string;
  kind: "human" | "bot";
  stack: number;
  wearing: string[];
  inPot: string[];
  lost: string[];
  /** This street's bet so far. */
  streetBet: number;
  /** This hand's total committed (all streets). */
  committed: number;
  folded: boolean;
  allIn: boolean;
  busted: boolean;
  isButton: boolean;
  isSmallBlind: boolean;
  isBigBlind: boolean;
  isCurrent: boolean;
}

export interface PokerYourActions {
  canFold: boolean;
  canCheck: boolean;
  canCall: boolean;
  /** Chips it costs to call (0 when check is available). */
  callAmount: number;
  /** The clothing a call puts up. */
  callItems: string[];
  /** The highest street total chips alone reach; a bet above it puts up clothing. */
  chipsTo: number;
  canBet: boolean;
  minBet: number;
  canRaise: boolean;
  minRaiseTo: number;
  /** The maximum you can put your street total to, for either a bet or a raise
   * (i.e. your full stack, expressed as a street-total). */
  maxTo: number;
  canAllIn: boolean;
  canNextHand: boolean;
}

export interface PokerPublicView {
  gameType: "strip-poker";
  status: PokerStatus;
  handNumber: number;
  street: PokerStreet;
  communityCodes: string[];
  communityShort: string[];
  /** Everything put in across all seats, clothing at its value. */
  potTotal: number;
  /** The chips in it. */
  potChips: number;
  blinds: { smallBlind: number; bigBlind: number };
  /** In `seatOrder` order. */
  seats: PokerPublicSeat[];
  currentSeatId: string | null;
  yourSeatId: string | null;
  /** The viewer's own hole cards only — never another seat's. */
  yourHoleCards: Array<{ code: string; short: string; label: string }>;
  /** The viewer's current best hand using the visible community cards, or null
   * before the flop (evaluateBest needs >= 5 cards, so it's only meaningful
   * once `community.length >= 3`). */
  yourHandLabel: string | null;
  yourActions: PokerYourActions;
  /** The last completed hand's outcome (reveals + pot awards). Public — the whole
   * table sees showdown reveals once a hand concludes. */
  handResults: PokerHandResults | null;
  lastOutcome: StripHandOutcome | null;
  winnerSeatId: string | null;
  lastAction: { seatId: string; summary: string } | null;
  recentLog: GameEvent[];
  config: PokerConfig;
  dealerCharacterId: string | null;
}
