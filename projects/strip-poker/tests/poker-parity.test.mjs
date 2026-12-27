import assert from "node:assert/strict";
import { test } from "node:test";
import { engineOf, packageFolder } from "./helpers.mjs";
import { recorded, transcripts } from "./poker-parity.mjs";

test("with chips and no clothing it plays Poker 1.0.10's own games, move for move", async () => {
  assert.deepEqual(transcripts(await engineOf(packageFolder)), recorded());
});
