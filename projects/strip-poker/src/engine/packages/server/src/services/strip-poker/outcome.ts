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

const nameIn = (outcome: Pick<StripHandOutcome, "table">, seatId: string) =>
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

/** The message that closes a game: who won, and what everyone is left in. */
export function recapText(outcome: StripHandOutcome): string {
  const winner = outcome.gameWinnerSeatId ? nameIn(outcome, outcome.gameWinnerSeatId) : null;
  return [
    "**Strip Poker — game over**",
    winner ? `${winner} wins the game!` : "Nobody is left with the most: it ends level.",
    "",
    "**How everyone ends up**",
    ...outcome.table.map((seat) => `- ${seat.name}: ${seat.wearing.length ? list(seat.wearing) : "nothing left"}`),
  ].join("\n");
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
        "# What just came off",
        ...(outcome.lost.length
          ? outcome.lost.map((loss) => `- ${nameIn(outcome, loss.seatId)} just lost: ${list(loss.items)}`)
          : ["- Nothing: nobody lost any clothing this hand."]),
        "React to these exact items: who lost them and what that leaves them in.",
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
  outcome: Pick<StripHandOutcome, "table" | "winnerSeatIds">,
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
        : coversBody(seat.wearing)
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
      winners.length
        ? `${list(winners)} ${winners.length > 1 ? "have" : "has"} just won the hand and ${winners.length > 1 ? "look" : "looks"} pleased; the others laugh, groan or shake their heads.`
        : "The hand is still being played: everyone studies their cards, teasing each other.",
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
 * Whether a card may be drawn uncovered: its age field, or an "Age: N" line starting a line of its description or
 * personality, gives an age, and every age so given is 18 or over.
 */
export function provenAdult(ageFields: readonly unknown[], ownText: string): boolean {
  const ages = [
    ...ageFields.map((field) => /^\s*(\d{1,3})\b/.exec(String(field ?? ""))?.[1]).filter(Boolean).map(Number),
    ...[...ownText.matchAll(/^[\s*_-]*age\b["'*\s]*[:=]["'*\s]*(\d{1,3})\b/gim)].map((match) => Number(match[1])),
  ];
  return ages.length > 0 && ages.every((age) => age >= 18);
}

/**
 * The age a card states, or null. A labelled age ("Age: 27") wins over one in the prose ("a 27-year-old"), which may be
 * about someone else.
 */
export function statedAge(text: string): number | null {
  const labelled = /\bage\b["'*\s]*[:=]["'*\s]*(\d{1,4})\b/i.exec(text);
  const prose = /\b(\d{1,4})[\s-]*(?:years?[\s-]*old|y\/?o\b)/i.exec(text) ?? /\baged (\d{1,4})\b/i.exec(text);
  const age = Number((labelled ?? prose)?.[1] ?? Number.NaN);
  return Number.isFinite(age) ? age : null;
}
