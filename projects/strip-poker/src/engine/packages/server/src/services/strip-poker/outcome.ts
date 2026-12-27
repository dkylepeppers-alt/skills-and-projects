// What the chat hears and sees after a hand: the outcome's text, the characters' reactions and the table's picture.
// Text in, text out; server-entry.ts does the reading, the model calls and the posting.
import { coversBody } from "../../../../shared/src/features/turn-games/strip-poker/clothing.js";
import type { StripHandOutcome } from "../../../../shared/src/features/turn-games/strip-poker/types.js";

export interface Player {
  id: string;
  name: string;
  /** The card's own fields, already cut to size. */
  about: string;
  looks: string;
  avatarPath: string | null;
}

export interface StyleProfile {
  styleText?: unknown;
  positiveTags?: unknown;
  negativeTags?: unknown;
}

const list = (items: readonly string[]) =>
  items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

const nameIn = (outcome: StripHandOutcome, seatId: string) =>
  outcome.table.find((seat) => seat.seatId === seatId)?.name ?? seatId;

function wearingLine(seat: StripHandOutcome["table"][number], withChips: boolean): string {
  const wearing = seat.wearing.length ? list(seat.wearing) : "nothing left";
  return `${seat.name}: ${withChips ? `${seat.chips} chips, ` : ""}${wearing}${seat.out ? " (out of the game)" : ""}`;
}

/** The outcome message: who won, who lost what, and where that leaves everyone. */
export function outcomeText(outcome: StripHandOutcome, noChips: boolean): string {
  const winners = outcome.winnerSeatIds.map((id) => nameIn(outcome, id));
  const chipsWon = outcome.winnerSeatIds.map((id) =>
    outcome.awards.filter((a) => a.seatId === id && !a.uncalled).reduce((sum, a) => sum + a.chips, 0),
  );
  const won = winners.map((name, i) => (noChips || !chipsWon[i] ? name : `${name} (${chipsWon[i]} chips)`));
  const how = outcome.byFold ? "everyone else folded" : (outcome.winningHand ?? "showdown").toLowerCase();
  const lines = [
    `**Strip Poker, hand ${outcome.handNumber}** — ${won.length > 1 ? `${list(won)} split it` : `${won[0] ?? "Nobody"} wins`}: ${how}.`,
    ...outcome.lost.map((loss) => `${nameIn(outcome, loss.seatId)} loses: ${list(loss.items)}.`),
    ...(outcome.lost.length ? [] : ["Nobody loses any clothing."]),
    ...outcome.outSeatIds.map((id) => `${nameIn(outcome, id)} has nothing left to put up and is out of the game.`),
    "",
    "**Still wearing**",
    ...outcome.table.map((seat) => `- ${wearingLine(seat, !noChips)}`),
  ];
  if (outcome.gameOver) {
    lines.push("", `**${outcome.gameWinnerSeatId ? `${nameIn(outcome, outcome.gameWinnerSeatId)} wins the game!` : "The game is over."}**`);
  }
  return lines.join("\n");
}

/** One call for every character's reaction, so they can play off each other. */
export function reactionMessages(
  outcome: StripHandOutcome,
  noChips: boolean,
  players: readonly Player[],
  recentChat: string,
): Array<{ role: "system" | "user"; content: string }> {
  return [
    {
      role: "system",
      content: [
        "You write the table talk of a strip poker game between adults in an ongoing group chat. Each character below reacts to the hand that just ended, in their own voice, with their own temper, humour and relationships.",
        "Go by the facts of the hand. What each player is wearing right now is listed: never have anyone wear something they lost, or lose something they still wear. A player keeps what the list says they keep.",
        "One to three sentences each, spoken and with short actions if that suits the chat. Write in the chat's language. Do not write for anyone who is not listed as a character, and do not decide what the user's persona says or does.",
        'Answer with JSON only: {"reactions":[{"id":"<character id>","text":"<what they say>"}]}, one entry per character, in the order they would speak.',
        "",
        "# Characters",
        ...players.map((player) => `## ${player.name} (id: ${player.id})\n${player.about}`),
      ].join("\n"),
    },
    {
      role: "user",
      content: [
        ...(recentChat ? ["# The chat so far", recentChat, ""] : []),
        "# The hand that just ended",
        outcomeText(outcome, noChips),
        "",
        "# What each player has lost so far",
        ...outcome.table.map((seat) => `- ${seat.name}: ${seat.lost.length ? list(seat.lost) : "nothing"}`),
      ].join("\n"),
    },
  ];
}

/** The model's answer as lines for characters who were asked, one each. */
export function readReactions(parsed: unknown, players: readonly Player[]): Array<{ id: string; text: string }> {
  const rows = Array.isArray(parsed) ? parsed : ((parsed as { reactions?: unknown } | null)?.reactions ?? []);
  const seen = new Set<string>();
  return (Array.isArray(rows) ? rows : []).flatMap((row: { id?: unknown; name?: unknown; text?: unknown } | null) => {
    const player = players.find((p) => p.id === row?.id || p.name === row?.id || p.name === row?.name);
    const text = typeof row?.text === "string" ? row.text.trim() : "";
    if (!player || !text || seen.has(player.id)) return [];
    seen.add(player.id);
    return [{ id: player.id, text }];
  });
}

const words = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/**
 * The picture's prompt. It shows what each player still wears.
 *
 * `uncovered` is true only when every seat's card states an age of 18 or over (server-entry.ts decides). Then the
 * picture shows exactly what is left on, nothing at all included. Otherwise the 1.0.0 guard holds: anyone whose
 * remaining clothes no longer cover them has a blanket round them, and the negative prompt rules out nudity.
 */
export function picturePrompt(
  outcome: StripHandOutcome,
  looks: ReadonlyMap<string, string>,
  style: StyleProfile,
  uncovered = false,
) {
  const people = outcome.table.map((seat) => {
    const noList = !seat.wearing.length && !seat.lost.length;
    const wearing = noList
      ? "wearing casual clothes"
      : uncovered
        ? seat.wearing.length
          ? `wearing only ${list(seat.wearing)}`
          : "wearing nothing at all"
        : coversBody(seat.wearing) && !seat.wearing.some((item) => REVEALING.test(item))
          ? `wearing ${list(seat.wearing)}`
          : "wrapped from the shoulders down in a large thick blanket";
    const appearance = looks.get(seat.seatId);
    return `- ${seat.name}, an adult${appearance ? `: ${appearance}` : ""}; ${wearing}${seat.out ? "; out of the game, watching" : ""}`;
  });
  const lost = outcome.table.flatMap((seat) => seat.lost).slice(-12);
  const winners = outcome.winnerSeatIds.map((id) => nameIn(outcome, id));
  return {
    prompt: [
      [words(style.positiveTags), words(style.styleText)].filter(Boolean).join(", "),
      `Wide scene of a relaxed card night: exactly ${outcome.table.length} adults sit around a round poker table with cards${outcome.table.some((s) => s.chips) ? " and chips" : ""} on it, seen from across the table, warm lamplight.`,
      ...people,
      ...(lost.length ? [`Folded on a chair beside the table: ${list(lost)}.`] : []),
      `${list(winners)} ${winners.length > 1 ? "have" : "has"} just won the hand and ${winners.length > 1 ? "look" : "looks"} pleased; the others laugh, groan or shake their heads.`,
      `Each person appears once and matches their reference picture's face and hair where one is given, but wears only what is listed here. Friendly, comic mood${uncovered ? "." : ", everyone fully covered by clothes or blanket."}`,
    ]
      .filter(Boolean)
      .join("\n"),
    negativePrompt: [
      uncovered
        ? "child, teenager, duplicate person, extra people, text, watermark"
        : "nudity, nude, topless, bare chest, exposed breasts, nipples, genitals, nsfw, sexual pose, lingerie, child, teenager, duplicate person, extra people, text, watermark",
      words(style.negativeTags),
    ]
      .filter(Boolean)
      .join(", "),
  };
}

/**
 * The age a card states, or null. A labelled age ("Age: 27") wins over one in the prose ("a 27-year-old"), which may be
 * about someone else.
 */
const UNDER_18_WORDS =
  "one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen";

/** Words in a card that point to someone under 18. Any of them keeps every picture of that table covered. */
export const MINOR_HINT = new RegExp(
  String.raw`\b(?:child\w*|kids?|kiddo\w*|(?:pre-?)?teen\w*|tween\w*|adolescen\w*|minors?|under-?age\w*|juvenile\w*|` +
    String.raw`loli\w*|shota\w*|school-?(?:girl|boy|kid|child)\w*|(?:high|middle|junior|elementary|grade|primary|` +
    String.raw`secondary)[\s-]?school\w*|\d{1,2}(?:st|nd|rd|th)[\s-]?grade\w*|(?:freshman|sophomore|junior|senior) (?:in|at|of) ` +
    String.raw`(?:high|middle) school|(?:little|young|younger) (?:girl|boy|sister|brother)s?|` +
    String.raw`(?:${UNDER_18_WORDS})[\s-]*(?:years?[\s-]*old|y\/?o)|aged (?:${UNDER_18_WORDS})|` +
    String.raw`age\W{0,4}[:=]\W{0,4}(?:${UNDER_18_WORDS}))\b`,
  "i",
);

/** One age, in digits or as a word under 18. Every age pattern uses it, so the two forms can't drift apart. */
const AGE = String.raw`(\d{1,3}|${UNDER_18_WORDS})`;
const AGE_PATTERNS = [
  String.raw`\bage\b["'*\s]*[:=\-–]?["'*\s]*${AGE}\b`,
  String.raw`\b${AGE}[\s-]*(?:years?|yrs?)[\s-]*(?:old|of age)\b`,
  String.raw`\b${AGE}[\s-]*y\/?o\b`,
  String.raw`\b(?:aged|turned|turning) ${AGE}\b`,
  // "she is sixteen", "I'm 16", "she's now only 15", "turns 16". A wrong hit only keeps the blanket on.
  String.raw`(?:\b(?:am|are|is|was|were|be|turns?)|['’](?:m|s|re))(?:\s+(?:now|only|just|still|barely|almost|nearly))*\s+(?:(${UNDER_18_WORDS})\b|(\d{1,3})\b(?![\s-]*(?:feet|foot|ft|inch|inches|cm|kg|lbs?|pounds|%|percent|times|minutes|hours|days|weeks|months|o'clock|am|pm)\b))`,
];
const wordAge = (word: string) => UNDER_18_WORDS.split("|").indexOf(word.toLowerCase()) + 1;

/** Every age the text gives, labelled ("Age: 27", "age 27") or in prose ("a 27-year-old", "turned sixteen"). */
export function agesIn(text: string): number[] {
  return AGE_PATTERNS.flatMap((pattern) =>
    [...text.matchAll(new RegExp(pattern, "gim"))].map((match) => {
      const token = match[1] ?? match[2] ?? "";
      return /^\d+$/.test(token) ? Number(token) : wordAge(token);
    }),
  );
}

/**
 * Whether a card may be drawn without the clothing guard. Fails closed: the proof has to be the card's age field or an
 * "Age: N" line, every such age has to be 18 or over, no age anywhere in the card may be under 18 (a prose age can be
 * someone else's, so it never proves adulthood but can still rule it out), and no word may point younger.
 */
export function provenAdult(ageFields: readonly unknown[], ownText: string, cardText: string): boolean {
  const proof: number[] = [];
  for (const raw of ageFields) {
    const field = raw === undefined || raw === null ? "" : String(raw).trim();
    if (!field) continue;
    const parsed = /^(\d{1,3})(?:\s*(?:years?(?:\s*old)?|y\/?o))?$/i.exec(field);
    if (!parsed) return false;
    proof.push(Number(parsed[1]));
  }
  // An "Age: N" line of the card's own description or personality, at the start of a line.
  proof.push(...[...ownText.matchAll(/^[\s*_-]*age\b["'*\s]*[:=]["'*\s]*(\d{1,3})\b/gim)].map((match) => Number(match[1])));
  if (!proof.length || proof.some((age) => age < 18)) return false;
  if (agesIn(cardText).some((age) => age < 18)) return false;
  return !MINOR_HINT.test(cardText);
}

/**
 * Whether an age field, read loosely, points under 18: a word age ("sixteen", "about sixteen") or any number under 18
 * in it ("~16", "approx. 16", "16yrs"). Only for blocking a seat; proof of adulthood stays strict (provenAdult).
 */
export function wordAgeUnder18(field: unknown): boolean {
  if (field === undefined || field === null || typeof field === "object") return false;
  const value = String(field);
  if (new RegExp(String.raw`\b(?:${UNDER_18_WORDS})\b`, "i").test(value)) return true;
  return [...value.matchAll(/\d{1,3}/g)].some((match) => Number(match[0]) < 18);
}

/** Labelled ages in the text ("Age: 16", "Age: sixteen"), as numbers. */
export function labelledAges(text: string): number[] {
  return [...text.matchAll(new RegExp(String.raw`\bage\b["'*\s]*[:=]["'*\s]*(\d{1,4}|${UNDER_18_WORDS})\b`, "gi"))].map(
    (match) => (/^\d+$/.test(match[1]!) ? Number(match[1]) : wordAge(match[1]!)),
  );
}

/** Wear that may show more than ordinary clothes. In a guarded picture any of it means the blanket. */
const REVEALING =
  /\b(?:sheer|transparent|see[\s-]?through|translucent|low-?cut|plunging|topless|bottomless|corset|bustier|micro\w*|skimpy|revealing|nipple\w*|strapless|fishnet\w*|mesh|open|unbuttoned|unzipped|crotchless|cut-?outs?|backless|lingerie|negligee|nightie|bikini|thong|g-?string|bra|bralette|panties|underwear|boxers|briefs|lace|lacy|pasties|towel|harness)\b/i;

export function statedAge(text: string): number | null {
  const labelled = /\bage\b["'*\s]*[:=]["'*\s]*(\d{1,4})\b/i.exec(text);
  const prose = /\b(\d{1,4})[\s-]*(?:years?[\s-]*old|y\/?o\b)/i.exec(text) ?? /\baged (\d{1,4})\b/i.exec(text);
  const age = Number((labelled ?? prose)?.[1] ?? Number.NaN);
  return Number.isFinite(age) ? age : null;
}
