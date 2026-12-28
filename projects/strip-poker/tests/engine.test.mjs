// The rules, played through the built package's engine.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { callDown, deal, engineOf, packageFolder, play, random, randomMove, table } from "./helpers.mjs";

const engine = await engineOf(packageFolder);
const clothes = (counts) =>
  Object.fromEntries(Object.entries(counts).map(([id, n]) => [id, Array.from({ length: n }, (_, i) => `${id}${i + 1}`)]));
const items = (state, id, itemState) => state.clothing[id].filter((item) => item.state === itemState).map((item) => item.name);
/** Chips a seat starts the hand with. The engine deals everyone the same stack, so the tests set them after the deal. */
const withChips = (state, stacks) => {
  const next = structuredClone(state);
  for (const [id, chips] of Object.entries(stacks)) next.stacks[id] = chips;
  return next;
};
// Heads-up the button posts the small blind and acts first before the flop.
const BLINDS = { startingStack: 1000, smallBlind: 10 };

describe("setup", () => {
  test("normal: Poker's stack; an item is worth 5 big blinds unless set", () => {
    const config = engine.normalizeConfig({ chipMode: "normal", startingStack: 1500, smallBlind: 15 });
    assert.equal(config.startingStack, 1500);
    assert.equal(config.itemValue, 150);
    assert.equal(engine.normalizeConfig({ itemValue: 77 }).itemValue, 77);
    const state = engine.setup(config, table("a", "b"), 1);
    assert.deepEqual([state.stacks.a + state.stacks.b, state.chipsIn.a + state.chipsIn.b], [3000 - 45, 45]);
  });
  test("short stack: 20 big blinds unless set", () => {
    assert.equal(engine.normalizeConfig({ chipMode: "short", smallBlind: 10 }).startingStack, 400);
    assert.equal(engine.normalizeConfig({ chipMode: "short", smallBlind: 10, shortStackBigBlinds: 8 }).startingStack, 160);
  });
  test("no chips: nobody has any, and everyone needs clothing", () => {
    const config = engine.normalizeConfig({ chipMode: "none", clothing: clothes({ a: 2, b: 2 }) });
    const state = engine.setup(config, table("a", "b"), 1);
    assert.deepEqual(state.stacks, { a: 0, b: 0 });
    assert.throws(() => engine.setup({ ...config, clothing: clothes({ a: 2 }) }, table("a", "b"), 1), /b has no clothing/);
  });
  test("a name in the config replaces the seat's own", () => {
    const config = engine.normalizeConfig({ seatNames: { a: "  Jake Morrison " } });
    const state = engine.setup(config, table("a", "b"), 1);
    assert.equal(state.seatNames.a, "Jake Morrison");
    assert.equal(state.seats[0].displayName, "Jake Morrison");
    assert.equal(state.seatNames.b, "b");
  });
  test("draw and reaction settings default and clamp", () => {
    const defaults = engine.normalizeConfig({});
    assert.deepEqual([defaults.drawWhen, defaults.reactWho], ["every_hand", "everyone"]);
    const bogus = engine.normalizeConfig({ drawWhen: "bogus", reactWho: "x" });
    assert.deepEqual([bogus.drawWhen, bogus.reactWho], ["every_hand", "everyone"]);
    const set = engine.normalizeConfig({ drawWhen: "manual", reactWho: "winners_losers" });
    assert.deepEqual([set.drawWhen, set.reactWho], ["manual", "winners_losers"]);
  });
  test("clothing lists are cleaned, and each player has their own", () => {
    const { clothing } = engine.normalizeConfig({ clothing: { a: [" red   hat ", "", 7, "coat"], b: "hat" } });
    assert.deepEqual(clothing, { a: ["red hat", "coat"] });
  });
});

describe("betting with clothing", () => {
  test("a call beyond the chips puts up an item, which counts in full in the pot", () => {
    // b has 0 chips behind and calls 40 with an item worth 50.
    let state = deal(engine, table("a", "b"), { ...BLINDS, itemValue: 50, clothing: clothes({ a: 3, b: 3 }) }, "a>b");
    state = callDownTo(state, "flop");
    state = withChips(state, { b: 0 });
    const first = engine.currentSeat(state);
    const pot = engine.publicView(state, "a").potTotal;
    if (first === "b") state = play(engine, state, "b", { type: "check" });
    state = play(engine, state, "a", { type: "bet", amount: 40 });
    const offer = engine.publicView(state, "b").yourActions;
    assert.equal(offer.callAmount, 40);
    assert.deepEqual(offer.callItems, ["b1"]);
    state = play(engine, state, "b", { type: "call" });
    const view = engine.publicView(state, "a");
    assert.equal(view.potTotal, pot + 40 + 50);
    assert.equal(view.potChips, pot + 40);
    assert.deepEqual(view.seats.find((seat) => seat.seatId === "b").inPot, ["b1"]);
  });
  test("the rest of an item's value covers that player's next bet in the same hand", () => {
    let state = deal(engine, table("a", "b"), { ...BLINDS, itemValue: 50, clothing: clothes({ a: 3, b: 3 }) }, "a>b");
    state = withChips(callDownTo(state, "flop"), { b: 0 });
    for (const street of ["flop", "turn"]) {
      if (engine.currentSeat(state) === "b") state = play(engine, state, "b", { type: "check" });
      state = play(engine, state, "a", { type: "bet", amount: street === "flop" ? 30 : 20 });
      state = play(engine, state, "b", { type: "call" });
    }
    assert.deepEqual(items(state, "b", "pot"), ["b1"]);
  });
  test("chips go first, and make up what whole items leave open", () => {
    let state = deal(engine, table("a", "b"), { ...BLINDS, itemValue: 50, clothing: clothes({ a: 3, b: 3 }) }, "a>b");
    state = withChips(callDownTo(state, "flop"), { b: 30 });
    if (engine.currentSeat(state) === "b") state = play(engine, state, "b", { type: "check" });
    state = play(engine, state, "a", { type: "bet", amount: 70 });
    state = play(engine, state, "b", { type: "call" });
    assert.deepEqual(items(state, "b", "pot"), ["b1"]);
    assert.equal(state.stacks.b, 10);
  });
  test("the loser's item comes off, and the winner is paid the chips only", () => {
    let state = deal(engine, table("a", "b"), { ...BLINDS, itemValue: 50, clothing: clothes({ a: 3, b: 3 }) }, "a>b");
    state = withChips(callDownTo(state, "flop"), { a: 500, b: 0 });
    if (engine.currentSeat(state) === "b") state = play(engine, state, "b", { type: "check" });
    state = play(engine, state, "a", { type: "bet", amount: 40 });
    state = callDown(engine, play(engine, state, "b", { type: "call" }));
    assert.deepEqual(items(state, "b", "lost"), ["b1"]);
    assert.deepEqual(items(state, "a", "worn"), ["a1", "a2", "a3"]);
    assert.equal(state.stacks.a, 500 + 40); // the two big blinds and a's own bet back; b's item is not chips
    assert.deepEqual(state.lastOutcome.lost, [{ seatId: "b", items: ["b1"] }]);
    assert.equal(state.stacks.b, 0);
    assert.equal(state.status, "hand_over"); // b still has two items, so b is still in
  });
  test("a winner keeps the item they put up and takes the chips", () => {
    let state = deal(engine, table("a", "b"), { ...BLINDS, itemValue: 50, clothing: clothes({ a: 3, b: 3 }) }, "b>a");
    state = withChips(callDownTo(state, "flop"), { a: 500, b: 0 });
    if (engine.currentSeat(state) === "b") state = play(engine, state, "b", { type: "check" });
    state = play(engine, state, "a", { type: "bet", amount: 40 });
    state = callDown(engine, play(engine, state, "b", { type: "call" }));
    assert.deepEqual(items(state, "b", "worn"), ["b1", "b2", "b3"]);
    assert.equal(state.stacks.b, 40 + 40);
    assert.deepEqual(state.lastOutcome.lost, []);
    assert.deepEqual(state.lastOutcome.kept, [{ seatId: "b", items: ["b1"] }]);
  });
  test("an item that covered only what nobody called comes back", () => {
    // a goes all in with three items and no chips; b can put up one.
    let state = deal(engine, table("a", "b"), { ...BLINDS, itemValue: 50, clothing: clothes({ a: 3, b: 1 }) }, "b>a");
    state = withChips(callDownTo(state, "flop"), { a: 0, b: 0 });
    if (engine.currentSeat(state) === "b") state = play(engine, state, "b", { type: "check" });
    state = play(engine, state, "a", { type: "all_in" });
    state = play(engine, state, "b", { type: "all_in" });
    assert.deepEqual(items(state, "a", "lost"), ["a1"]);
    assert.deepEqual(items(state, "a", "worn"), ["a2", "a3"]);
    assert.deepEqual(items(state, "b", "worn"), ["b1"]);
  });
  test("blinds can be posted with clothing", () => {
    let state = deal(engine, table("a", "b"), { ...BLINDS, itemValue: 100, clothing: clothes({ a: 2, b: 2 }) }, "a>b");
    state = withChips(callDown(engine, state), { a: 1000, b: 0 });
    state = play(engine, state, "a", { type: "next_hand" });
    assert.deepEqual(items(state, "b", "pot"), ["b1"]);
  });
  test("a folded item is lost", () => {
    let state = deal(engine, table("a", "b"), { ...BLINDS, itemValue: 50, clothing: clothes({ a: 3, b: 3 }) }, "b>a");
    state = withChips(callDownTo(state, "flop"), { a: 500, b: 0 });
    for (const move of [{ type: "bet", amount: 40 }, { type: "bet", amount: 60 }]) {
      if (engine.currentSeat(state) === "b") state = play(engine, state, "b", { type: "check" });
      state = play(engine, state, "a", move);
      state = play(engine, state, "b", { type: move.amount === 40 ? "call" : "fold" });
    }
    assert.deepEqual(items(state, "b", "lost"), ["b1"]);
    assert.deepEqual(state.lastOutcome.winnerSeatIds, ["a"]);
  });
});

describe("side pots", () => {
  /** a and b have chips, c is all in with one item worth 50. */
  function threeWay(cards) {
    let state = deal(engine, table("a", "b", "c"), { ...BLINDS, itemValue: 50, clothing: clothes({ a: 2, b: 2, c: 1 }) }, cards);
    state = withChips(callDownTo(state, "flop"), { a: 500, b: 500, c: 0 });
    let raised = false;
    while (state.street === "flop" && state.status === "active") {
      const id = engine.currentSeat(state);
      if (id === "c") state = play(engine, state, id, raised ? { type: "all_in" } : { type: "check" });
      else if (!raised) state = ((raised = true), play(engine, state, id, { type: "bet", amount: 200 }));
      else state = play(engine, state, id, { type: "call" });
    }
    return callDown(engine, state);
  }
  test("a player all in with clothing wins only the main pot, in chips", () => {
    const state = threeWay("c>a>b");
    // Main pot: three blinds of 20 and three times 50, of which c's 50 is the item. The side pot is 2 x 150.
    assert.deepEqual(
      state.lastOutcome.awards.map(({ seatId, amount, chips }) => ({ seatId, amount, chips })),
      [
        { seatId: "c", amount: 60 + 150, chips: 60 + 100 },
        { seatId: "a", amount: 300, chips: 300 },
      ],
    );
    assert.equal(state.stacks.c, 160);
    assert.deepEqual(items(state, "c", "worn"), ["c1"]);
    assert.deepEqual([state.stacks.a, state.stacks.b], [500 - 200 + 300, 500 - 200]);
  });
  test("losing the main pot takes the item and, with nothing left, the player out", () => {
    const state = threeWay("b>a>c");
    assert.deepEqual(items(state, "c", "lost"), ["c1"]);
    assert.deepEqual(state.lastOutcome.outSeatIds, ["c"]);
    assert.equal(state.stacks.b, 300 + 60 + 100 + 300);
    assert.equal(state.status, "hand_over");
  });
  test("a tie splits the chips, and both keep their clothing", () => {
    const state = threeWay("a=c>b");
    assert.deepEqual([...state.lastOutcome.winnerSeatIds].sort(), ["a", "c"]);
    assert.equal(state.stacks.c, 80);
    assert.deepEqual(state.lastOutcome.lost, []);
  });
});

describe("no chips", () => {
  const none = (counts) => ({ chipMode: "none", clothing: clothes(counts) });
  test("everyone antes one item, and all who don't win lose it", () => {
    let state = deal(engine, table("a", "b", "c"), none({ a: 2, b: 2, c: 2 }), "b>a>c");
    assert.deepEqual(["a", "b", "c"].map((id) => items(state, id, "pot")), [["a1"], ["b1"], ["c1"]]);
    state = callDown(engine, state);
    assert.deepEqual(["a", "b", "c"].map((id) => items(state, id, "lost")), [["a1"], [], ["c1"]]);
    assert.deepEqual(items(state, "b", "worn"), ["b1", "b2"]);
    assert.deepEqual(state.stacks, { a: 0, b: 0, c: 0 });
  });
  test("folding loses the ante, even with the best cards", () => {
    let state = deal(engine, table("a", "b", "c"), none({ a: 2, b: 2, c: 2 }), "a>b>c");
    while (engine.currentSeat(state) !== "a") state = play(engine, state, engine.currentSeat(state), { type: "check" });
    state = callDown(engine, play(engine, state, "a", { type: "fold" }));
    assert.deepEqual(items(state, "a", "lost"), ["a1"]);
    assert.deepEqual(state.lastOutcome.winnerSeatIds, ["b"]);
  });
  test("tied winners both keep their item", () => {
    const state = callDown(engine, deal(engine, table("a", "b", "c"), none({ a: 1, b: 2, c: 2 }), "a=b>c"));
    assert.deepEqual(["a", "b", "c"].map((id) => items(state, id, "lost")), [[], [], ["c1"]]);
  });
  test("you can bet articles, and a call puts up as many", () => {
    let state = deal(engine, table("a", "b", "c"), none({ a: 4, b: 4, c: 4 }), "b>a>c");
    const first = engine.currentSeat(state);
    assert.ok(engine.legalMoves(state, first).some((move) => move.type === "bet" && move.amount === 1));
    state = play(engine, state, first, { type: "bet", amount: 2 });
    assert.equal(items(state, first, "pot").length, 3);
    const next = engine.currentSeat(state);
    state = play(engine, state, next, { type: "call" });
    assert.equal(items(state, next, "pot").length, 3);
  });
  test("the hand's losers lose all they put in; the winner keeps theirs", () => {
    let state = deal(engine, table("a", "b"), none({ a: 4, b: 4 }), "b>a");
    const first = engine.currentSeat(state);
    state = play(engine, state, first, { type: "bet", amount: 2 });
    state = callDown(engine, play(engine, state, engine.currentSeat(state), { type: "call" }));
    assert.equal(items(state, "a", "lost").length, 3);
    assert.deepEqual(items(state, "b", "lost"), []);
    assert.equal(items(state, "b", "worn").length, 4);
  });
  test("an over-bet is matched only as far as the caller can", () => {
    let state = deal(engine, table("a", "b"), none({ a: 5, b: 2 }), "b>a");
    while (engine.currentSeat(state) !== "a") state = play(engine, state, engine.currentSeat(state), { type: "check" });
    state = play(engine, state, "a", { type: "bet", amount: 4 });
    state = callDown(engine, play(engine, state, "b", { type: "call" }));
    assert.equal(items(state, "a", "lost").length, 2);
    assert.equal(items(state, "a", "worn").length, 3);
  });
  test("a no-chips game begun before bets in articles keeps to fold and check", () => {
    const config = { ...engine.normalizeConfig(none({ a: 3, b: 3 })), itemValue: 100 };
    const state = engine.setup(config, table("a", "b"), 1);
    const id = engine.currentSeat(state);
    assert.deepEqual(engine.legalMoves(state, id).map((move) => move.type), ["fold", "check"]);
  });
  test("the model is told it may bet articles", () => {
    const state = deal(engine, table("a", "b"), none({ a: 3, b: 3 }), "a>b");
    const text = engine.describeForModel(state, engine.currentSeat(state)).instructions;
    assert.match(text, /bet/);
    assert.match(text, /article/);
    assert.doesNotMatch(text, /There is no betting/);
  });
  test("a player is out with the last item, and the last one left wins", () => {
    let state = callDown(engine, deal(engine, table("a", "b", "c"), none({ a: 1, b: 2, c: 1 }), "b>a>c"));
    assert.deepEqual(state.lastOutcome.outSeatIds, ["a", "c"]);
    assert.equal(state.status, "finished");
    assert.equal(state.winnerSeatId, "b");
  });
});

describe("the end of the game", () => {
  test("the game goes on without the human until one player is left", () => {
    let state = callDown(
      engine,
      deal(engine, table("a", "b", "c"), { chipMode: "none", clothing: clothes({ a: 1, b: 4, c: 4 }) }, "b>c>a"),
    );
    assert.deepEqual(state.bustedSeatIds, ["a"]);
    assert.equal(state.status, "hand_over");
    assert.deepEqual(engine.legalMoves(state, "a"), [{ type: "next_hand" }]);
    state = play(engine, state, "a", { type: "next_hand" });
    assert.deepEqual(items(state, "a", "pot"), []);
    assert.notEqual(engine.currentSeat(state), "a");
  });
  test("the hand limit ends it, and whoever has most left wins", () => {
    const state = callDown(
      engine,
      deal(engine, table("a", "b"), { ...BLINDS, handLimit: 1, clothing: clothes({ a: 9, b: 1 }) }, "b>a"),
    );
    assert.equal(state.status, "finished");
    assert.equal(state.winnerSeatId, "a");
  });
  test("600 random games: chips are never made or lost, winners keep their clothes, every game ends", () => {
    for (let seed = 1; seed <= 600; seed++) {
      const rnd = random(seed);
      const ids = [..."abcdefgh"].slice(0, 2 + Math.floor(rnd() * 7));
      const chipMode = ["normal", "short", "none"][seed % 3];
      const least = chipMode === "none" ? 1 : 0;
      const config = engine.normalizeConfig({
        chipMode,
        startingStack: 100 + Math.floor(rnd() * 400),
        smallBlind: 1 + Math.floor(rnd() * 25),
        shortStackBigBlinds: 3 + Math.floor(rnd() * 20),
        itemValue: 1 + Math.floor(rnd() * 300),
        blindIncreaseEveryHands: Math.floor(rnd() * 4),
        clothing: clothes(Object.fromEntries(ids.map((id) => [id, least + Math.floor(rnd() * 6)]))),
      });
      let state = engine.setup(config, table(...ids), seed);
      for (let step = 0; !engine.isTerminal(state).done; step++) {
        assert.ok(step < 20_000, `seed ${seed} does not end`);
        const id = engine.currentSeat(state);
        state = play(engine, state, id, randomMove(engine, state, id, rnd));
        const chips = ids.reduce((sum, seat) => sum + state.stacks[seat] + (state.chipsIn[seat] ?? 0), 0);
        assert.equal(chips, ids.length * config.startingStack, `seed ${seed}`);
        if (state.status === "active") continue;
        const { winnerSeatIds, lost } = state.lastOutcome;
        assert.ok(winnerSeatIds.length > 0 && lost.every((loss) => !winnerSeatIds.includes(loss.seatId)), `seed ${seed}`);
        for (const seat of ids) {
          const nothingLeft = state.stacks[seat] === 0 && items(state, seat, "worn").length === 0;
          assert.equal(state.bustedSeatIds.includes(seat), nothingLeft, `seed ${seed}, ${seat}`);
          assert.deepEqual(items(state, seat, "pot"), []);
        }
      }
      assert.equal(ids.length - state.bustedSeatIds.length, 1, `seed ${seed}`);
    }
  });
});

test("what the model is told: the stakes, everyone's clothes, and what a call would put up", () => {
  let state = deal(engine, table("a", "b"), { ...BLINDS, itemValue: 50, clothing: clothes({ a: 3, b: 3 }) }, "a>b");
  state = withChips(callDownTo(state, "flop"), { b: 0 });
  if (engine.currentSeat(state) === "b") state = play(engine, state, "b", { type: "check" });
  state = play(engine, state, "a", { type: "bet", amount: 40 });
  const { boardSummary, instructions } = engine.describeForModel(state, "b");
  assert.match(boardSummary, /strip poker/);
  assert.match(boardSummary, /a: .*wearing a1, a2, a3/);
  assert.match(instructions, /call 40 \(puts up your b1\)/);
  assert.equal(engine.toolManifests()[0].name, "strip_poker_action");
  assert.equal(engine.gameType, "strip-poker");
});

/** Everyone checks or calls until this street. */
function callDownTo(state, street) {
  let next = state;
  while (next.street !== street) {
    const id = engine.currentSeat(next);
    const canCheck = engine.legalMoves(next, id).some((move) => move.type === "check");
    next = play(engine, next, id, { type: canCheck ? "check" : "call" });
  }
  return next;
}
