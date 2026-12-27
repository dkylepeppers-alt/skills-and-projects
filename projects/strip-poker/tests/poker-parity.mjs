// Whole games of Poker, move by move, as a list of fingerprints: with chips and no clothing, Strip Poker must play them
// the same. poker-1.0.10-games.json holds Poker 1.0.10's; to write it again from a Marinara-Agents checkout:
//   node tests/poker-parity.mjs <Marinara-Agents>/packages/poker
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { engineOf, play, project, random, randomMove, table } from "./helpers.mjs";

export const RECORD = join(project, "tests/poker-1.0.10-games.json");
const GAMES = 300;

/** What both games know of a position. A bet's log line and the clothing are Strip Poker's own. */
const position = (state) => [
  state.stacks,
  state.committedTotal,
  state.currentBets,
  state.betToMatch,
  state.lastRaiseSize,
  state.foldedSeatIds,
  state.allInSeatIds,
  state.bustedSeatIds,
  state.actedSeatIds,
  state.community,
  state.holeCards,
  state.street,
  state.handNumber,
  state.blinds,
  state.buttonSeatId,
  state.handResults?.reveals ?? null,
];

/**
 * One game of random moves, up to where the two games part by design: Poker ends when the human is out, and in
 * Poker the small blind can neither check nor call when the big blind has less than it put up.
 */
export function transcript(engine, seed) {
  const rnd = random(seed);
  const ids = [..."abcdefgh"].slice(0, 2 + Math.floor(rnd() * 7));
  const config = engine.normalizeConfig({
    startingStack: 100 + Math.floor(rnd() * 900),
    smallBlind: 1 + Math.floor(rnd() * 25),
    blindIncreaseEveryHands: Math.floor(rnd() * 4),
    handLimit: Math.floor(rnd() * 12),
  });
  let state = engine.setup(config, table(...ids), seed);
  const hash = createHash("sha256");
  let moves = 0;
  while (!engine.isTerminal(state).done) {
    if (state.status === "active" && state.street === "preflop" && !state.actedSeatIds.length) {
      const bigBlind = engine.publicView(state, ids[0]).seats.find((seat) => seat.isBigBlind).seatId;
      if (Math.max(...Object.values(state.currentBets)) > state.currentBets[bigBlind]) break;
    }
    if (state.bustedSeatIds.includes(ids[0])) break;
    hash.update(JSON.stringify([position(state), engine.currentSeat(state), engine.legalMoves(state, engine.currentSeat(state))]));
    state = play(engine, state, engine.currentSeat(state), randomMove(engine, state, engine.currentSeat(state), rnd));
    moves += 1;
  }
  return `${moves}:${hash.digest("hex").slice(0, 16)}`;
}

export const transcripts = (engine) => Array.from({ length: GAMES }, (_, i) => transcript(engine, i + 1));
export const recorded = () => JSON.parse(readFileSync(RECORD, "utf8"));

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const poker = resolve(process.argv[2]);
  const { version } = JSON.parse(readFileSync(join(poker, "manifest.json"), "utf8"));
  if (!RECORD.includes(`-${version}-`)) throw new Error(`That is Poker ${version}; give the record its own file name.`);
  writeFileSync(RECORD, `${JSON.stringify(transcripts(await engineOf(poker)), null, 1)}\n`);
}
