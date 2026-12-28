// What the characters say: at a hand's big moments, and once it is over. Prompts out, lines in; server-entry.ts makes the
// model calls and posts the lines.
//
// Three things make the talk sound like people. Not everyone speaks every time. The facts say what a loss means to the
// one who lost (a scarf is nothing, a shirt is not, a third loss in a row stings). And in a roleplay the lines are
// written as that roleplay is written.
import { coversBody, garmentLayer } from "../../../../shared/src/features/turn-games/strip-poker/clothing.js";
import type { GameEvent } from "../../../../shared/src/features/turn-games/engine.types.js";
import type { PokerPublicView, StripHandOutcome, TableTalk } from "../../../../shared/src/features/turn-games/strip-poker/types.js";
import { list, nameIn, type Player } from "./outcome.js";

type Prompt = Array<{ role: "system" | "user"; content: string }>;
type Clothes = Pick<StripHandOutcome["table"][number], "wearing" | "lost">;

export interface TalkScene {
  /** `conversation`: chat messages. `characters`: roleplay, one reply per character. `narrated`: roleplay, one passage. */
  form: "conversation" | "characters" | "narrated";
  /** The user's own card, or null. Known to the characters, never spoken for. */
  persona: Player | null;
  recent: string;
  /** Who deals, if a character does. */
  dealer: string | null;
}

/** The one speaker of a narrated scene. */
export const NARRATOR_ID = "scene";
const LONGEST_LINE = 4000;

/** How dressed someone is, in words a person at the table would think. */
export function standing({ wearing, lost }: Clothes): string {
  if (!wearing.length) return lost.length ? "nothing left on" : "clothes not listed";
  if (!lost.length) return "still fully dressed";
  if (!coversBody(wearing)) return "no longer decently covered";
  return "still covered, with less to hide behind";
}

/** What losing these articles amounts to. */
function lossOf(items: readonly string[]): string {
  const layers = items.map(garmentLayer);
  if (layers.includes("under")) return "about as exposing as it gets";
  if (layers.some((layer) => layer === "full" || layer === "top" || layer === "bottom" || layer === null)) return "a loss that shows";
  return "a small thing to give up";
}

function handFacts(outcome: StripHandOutcome): string[] {
  const winners = list(outcome.winnerSeatIds.map((id) => nameIn(outcome, id))) || "Nobody";
  const shown = outcome.shown ?? [];
  return [
    outcome.byFold
      ? `${winners} won because everyone else folded. The cards were never shown, so nobody else knows whether it was a bluff.`
      : `${winners} won at the showdown.${shown.length ? ` Shown: ${shown.map(({ seatId, label }) => `${nameIn(outcome, seatId)} had ${label.toLowerCase()}`).join("; ")}.` : ""}`,
    ...(outcome.play?.length ? ["", "# How it was played", ...outcome.play.map((line) => `- ${line}`)] : []),
    "",
    "# What just came off",
    ...(outcome.lost.length
      ? outcome.lost.map(({ seatId, items }) => {
          const run = outcome.losingRun?.[seatId] ?? 1;
          return `- ${nameIn(outcome, seatId)} just lost: ${list(items)} (${lossOf(items)}${run > 1 ? `; hand ${run} in a row they have lost clothing` : ""})`;
        })
      : ["- Nothing: nobody lost any clothing this hand."]),
    ...outcome.kept.map(({ seatId, items }) => `- ${nameIn(outcome, seatId)} risked ${list(items)} and kept it`),
    ...outcome.outSeatIds.map((id) => `- ${nameIn(outcome, id)} has nothing left to bet and is out of the game, but still in the room`),
    ...(outcome.gameOver
      ? [`- The game is over${outcome.gameWinnerSeatId ? `: ${nameIn(outcome, outcome.gameWinnerSeatId)} won it` : ""}.`]
      : []),
    "",
    "# Where that leaves everyone",
    ...outcome.table.map((seat) => tableLine(seat.name, seat)),
  ];
}

const tableLine = (name: string, clothes: Clothes) =>
  `- ${name}: ${clothes.wearing.length ? list(clothes.wearing) : "nothing"} (${standing(clothes)}${clothes.lost.length ? `; lost so far: ${list(clothes.lost)}` : ""})`;

const FORMS: Record<TalkScene["form"], string> = {
  conversation:
    "This is a group chat. Each entry is one message as that person would send or say it, in the length and style the chat already has. Most are one line. A short action is fine only if the chat uses them.",
  characters:
    "This is a roleplay scene. Each entry is that character's own short beat, one short paragraph at most, written the way the scene is written: same person, tense, formatting and mix of narration and dialogue.",
  narrated:
    "This is a roleplay scene told by one narrator. Write one continuous passage of one to three short paragraphs that carries the scene on, in the way it is written: same person, tense, formatting and mix of narration and dialogue. Only those with a reason to act or speak appear in it.",
};

const VOICE = [
  "Write people, not commentators:",
  "- Everyone has their own reason to react or not. Start from who they are, how they feel about the others here, and what this cost them. Someone shy, proud, competitive or bored takes the same loss differently, and may hide it badly.",
  "- Size it right. A small loss gets a shrug, a joke or nothing. A loss that shows changes how someone sits, looks and talks. Nerves, sulking, smugness and grudges carry over from earlier hands.",
  "- Uneven is natural. One person may say two words while another goes on; some only half follow the game. Do not give everybody a clever line, and do not have them all make the same point.",
  "- They talk to each other: answer what was last said, interrupt, change the subject. Names only where people would really use them.",
  "- Nobody recites the result, lists garments, explains poker or announces their feelings. Everyone saw it happen.",
  "- Use no joke, opening or gesture that is already in the chat below.",
  "Facts are fixed: what each person wears is listed. Nobody takes off, puts back on or loses anything beyond that, and no one bets, deals or shows cards here.",
];

function system(scene: TalkScene, players: readonly Player[], task: string): string {
  const narrated = scene.form === "narrated";
  return [
    `You write the table talk of a strip poker game between adults. ${task}`,
    FORMS[scene.form],
    "",
    ...VOICE,
    `Write in the chat's language. ${
      scene.persona
        ? `${scene.persona.name} is the user's character: others may speak to or look at them, but never write what ${scene.persona.name} says, does, thinks or feels.`
        : "Never write what the user says, does, thinks or feels."
    }`,
    narrated
      ? `Answer with JSON only: {"reactions":[{"id":"${NARRATOR_ID}","text":"<the passage>"}]}.`
      : 'Answer with JSON only: {"reactions":[{"id":"<character id>","text":"<their line>"}]}, in the order things are said. Only the characters listed here may speak. One may come back a second time to answer someone.',
    "",
    "# Characters",
    ...players.map((player) => `## ${player.name}${narrated ? "" : ` (id: ${player.id})`}\n${player.about}`),
    ...(scene.persona ? ["", "# The user's character (do not write for them)", `## ${scene.persona.name}\n${scene.persona.about.slice(0, 1200)}`] : []),
  ].join("\n");
}

const chatSoFar = (scene: TalkScene) => [
  ...(scene.recent ? ["# The chat so far", scene.recent, ""] : []),
  ...(scene.dealer ? [`${scene.dealer} is dealing.`, ""] : []),
];

/** One call for the whole table once a hand is over, so the characters can play off each other. */
export function reactionMessages(outcome: StripHandOutcome, players: readonly Player[], scene: TalkScene): Prompt {
  const task =
    "A hand has just ended. Pick who would really react: whoever just lost clothing nearly always does, the winner often, and the others only when they have something to say. Whoever has nothing to say is left out.";
  return [
    { role: "system", content: system(scene, players, task) },
    { role: "user", content: [...chatSoFar(scene), `# Hand ${outcome.handNumber} just ended`, ...handFacts(outcome)].join("\n") },
  ];
}

/** The most entries a moment in the middle of a hand may take. */
export const TALK_LINES = 2;

/** One call for a moment in the middle of a hand. */
export function talkMessages(view: PokerPublicView, events: readonly GameEvent[], players: readonly Player[], scene: TalkScene): Prompt {
  const task = `A hand is still being played. Write the table talk of this one moment: at most ${TALK_LINES} short entries, often just one, and {"reactions":[]} when people would simply play on.`;
  const next = view.seats.find((seat) => seat.seatId === view.currentSeatId);
  return [
    { role: "system", content: system(scene, players, task) },
    {
      role: "user",
      content: [
        ...chatSoFar(scene),
        `# Hand ${view.handNumber}, still being played`,
        `On the table: ${view.communityShort.join(" ") || "no shared cards yet"}.`,
        "",
        "# What just happened",
        ...events.map((event) => `- ${event.message}`),
        ...(next ? [`- Now it is ${next.displayName}'s turn. What they will do is not known yet.`] : []),
        "",
        "# The players",
        ...view.seats.map((seat) => {
          const risk = seat.inPot.length ? ` At stake, still on: ${list(seat.inPot)}.` : "";
          const out = seat.busted ? " Out of the game, watching." : seat.folded ? " Folded." : seat.allIn ? " All in." : "";
          return `${tableLine(seat.displayName, { wearing: [...seat.wearing, ...seat.inPot], lost: seat.lost })}.${risk}${out}`;
        }),
        "",
        "You do not know anyone's cards. They may brag, bluff or complain about theirs, but never name them. The hand is undecided: nothing has come off.",
      ].join("\n"),
    },
  ];
}

/**
 * The model's lines, in order, for the players who were asked: up to two each. Null when the answer is no list at all;
 * an empty list means that nobody had anything to say.
 */
export function readReactions(
  parsed: unknown,
  players: ReadonlyArray<Pick<Player, "id" | "name">>,
  most = 8,
): Array<{ id: string; text: string }> | null {
  const rows = Array.isArray(parsed) ? parsed : (parsed as { reactions?: unknown } | null)?.reactions;
  if (!Array.isArray(rows)) return null;
  const times = new Map<string, number>();
  const lines: Array<{ id: string; text: string }> = [];
  for (const row of rows as Array<{ id?: unknown; name?: unknown; text?: unknown } | null>) {
    const player = players.find((p) => p.id === row?.id || p.name === row?.id || p.name === row?.name);
    if (!player || typeof row?.text !== "string") continue;
    // "Mira: Oh, come on." is posted under Mira's name already.
    const said = row.text.trim();
    const line = (said.startsWith(`${player.name}:`) ? said.slice(player.name.length + 1) : said).trim().slice(0, LONGEST_LINE);
    const before = times.get(player.id) ?? 0;
    if (!line || before >= 2) continue;
    times.set(player.id, before + 1);
    lines.push({ id: player.id, text: line });
    if (lines.length >= most) break;
  }
  return lines;
}

/** The part of a capped log that `seen`, an earlier copy of it, does not have yet. */
export function newEvents(seen: readonly GameEvent[], log: readonly GameEvent[]): GameEvent[] {
  const key = (event: GameEvent) => `${event.type}|${event.message}`;
  for (let size = Math.min(seen.length, log.length); size > 0; size--) {
    const from = seen.length - size;
    if (log.slice(0, size).every((event, i) => key(event) === key(seen[from + i]!))) return log.slice(size);
  }
  return [...log];
}

/** How much each kind of move gives people to talk about. */
const WEIGHTS: Record<string, number> = { raise: 2, bet: 2, call: 1, fold: 1 };
const THRESHOLD: Record<TableTalk, number> = { natural: 4, chatty: 2, quiet: Number.POSITIVE_INFINITY };

/**
 * Whether enough has happened since the last talk. Clothing going into the pot, or an all-in, is always enough. New cards
 * on the table count when a character deals them.
 */
export function worthTalking(events: readonly GameEvent[], talk: TableTalk, characterDeals = false): boolean {
  const weightOf = (event: GameEvent) =>
    event.type === "street_dealt" && characterDeals ? 2 : (WEIGHTS[event.type] ?? 0);
  const weight = events.reduce(
    (sum, event) => sum + (/, putting up | \(all in\)/.test(event.message) ? THRESHOLD.natural : weightOf(event)),
    0,
  );
  return weight >= THRESHOLD[talk];
}
