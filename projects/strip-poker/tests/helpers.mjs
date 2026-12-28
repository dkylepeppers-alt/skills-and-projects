// The tests run the package's built server.mjs as the Engine loads it: activate() with a stand-in for the Engine's api.
//   STRIP_POKER_PACKAGE=<folder> tests another build than the newest release (build.mjs writes build/package).
import { readdirSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// server.mjs takes zod from the Engine. Here nothing is installed, so its schemas are inert: they accept nothing, and the
// game then cleans a config field by field, which is the path the tests are about.
registerHooks({
  resolve: (specifier, context, next) =>
    specifier === "zod" ? { url: "stub:zod", shortCircuit: true } : next(specifier, context),
  load: (url, context, next) =>
    url === "stub:zod"
      ? {
          format: "module",
          shortCircuit: true,
          source: `export const z = new Proxy(() => {}, {
            get: (_, key) => (key === "safeParse" ? () => ({ success: false }) : z),
            apply: () => z,
          });`,
        }
      : next(url, context),
});

export const project = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const newest = () =>
  readdirSync(join(project, "releases")).sort((a, b) => a.localeCompare(b, "en", { numeric: true })).at(-1);
export const packageFolder = resolve(process.env.STRIP_POKER_PACKAGE ?? join(project, "releases", newest(), "package"));

export async function engineOf(folder) {
  const { activate } = await import(pathToFileURL(join(folder, "server.mjs")).href);
  let engine;
  await activate({
    app: {},
    api: {
      runtime: {},
      registerTurnGameEngine: (registered) => ((engine = registered), () => {}),
      registerConversationCommand: () => () => {},
      registerPromptContext: () => () => {},
      files: { readText: async () => null, write: async () => {}, remove: async () => false },
      registerRoutes: async () => () => {},
    },
  });
  return engine;
}

export const seat = (seatId, kind = "bot") => ({ seatId, kind, displayName: seatId });
export const table = (...ids) => ids.map((id, i) => seat(id, i === 0 ? "human" : "bot"));

/** Plays one move that must be legal, and returns the next state. */
export function play(engine, state, seatId, move) {
  const result = engine.applyMove(state, seatId, move);
  if (!result.ok) throw new Error(`${seatId} ${JSON.stringify(move)}: ${result.error}`);
  return result.state;
}

/** Everyone checks or calls until the hand is over. */
export function callDown(engine, state) {
  let next = state;
  while (next.status === "active") {
    const id = engine.currentSeat(next);
    const moves = engine.legalMoves(next, id).map((move) => move.type);
    next = play(engine, next, id, { type: moves.includes("check") ? "check" : "call" });
  }
  return next;
}

/** Who has the better cards in the first hand of this seed, best first: [["b"], ["a", "c"]] is a tie for second. */
function ranking(engine, seats, seed) {
  const order = [];
  while (order.flat().length < seats.length - 1) {
    let state = engine.setup(engine.normalizeConfig({ startingStack: 1_000_000 }), seats, seed);
    while (state.status === "active") {
      const id = engine.currentSeat(state);
      const out = order.flat().includes(id);
      const canCheck = engine.legalMoves(state, id).some((move) => move.type === "check");
      state = play(engine, state, id, { type: out ? "fold" : canCheck ? "check" : "call" });
    }
    order.push([...state.lastOutcome.winnerSeatIds].sort());
  }
  const last = seats.map((s) => s.seatId).filter((id) => !order.flat().includes(id));
  return last.length ? [...order, last] : order;
}

/** A game whose first hand ranks the players' cards like this, best first, e.g. "b>a=c". */
export function deal(engine, seats, config, cards) {
  for (let seed = 1; seed < 5000; seed++) {
    if (ranking(engine, seats, seed).map((tied) => tied.join("=")).join(">") === cards) {
      return engine.setup(engine.normalizeConfig(config), seats, seed);
    }
  }
  throw new Error(`No seed deals ${cards}.`);
}

/** A small repeatable random source. */
export function random(seed) {
  let x = seed >>> 0 || 1;
  return () => {
    x = (x + 0x6d2b79f5) >>> 0;
    let t = Math.imul(x ^ (x >>> 15), 1 | x);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** A random legal move, with random bet sizes. */
export function randomMove(engine, state, seatId, rnd) {
  const moves = engine.legalMoves(state, seatId);
  // Folding everything away tells little: fold rarely.
  const pool = moves.filter((move) => move.type !== "fold" || moves.length === 1 || rnd() < 0.3);
  const move = pool[Math.floor(rnd() * pool.length)];
  const max = engine.publicView(state, seatId).yourActions?.maxTo ?? 0;
  if (move.type === "bet") return { type: "bet", amount: move.amount + Math.floor(rnd() * (max - move.amount + 1) * 0.5) };
  if (move.type === "raise") {
    return { type: "raise", toAmount: move.toAmount + Math.floor(rnd() * (max - move.toAmount + 1) * 0.5) };
  }
  return move;
}
