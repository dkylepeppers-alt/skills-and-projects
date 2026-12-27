// The Strip Poker table snapshot, in the shared turn-game store (turn-game.store.ts).
import type { PokerPublicView } from "../../../shared/src/features/turn-games/strip-poker/types";
import { createTurnGameStore } from "./turn-game.store";

export const useStripPokerGameStore = createTurnGameStore<PokerPublicView>();
