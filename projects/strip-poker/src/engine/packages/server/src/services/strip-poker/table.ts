// The table in a Roleplay chat. The Engine starts and plays turn games in Conversation chats only, so there the package
// keeps the game itself, one file per chat in its own folder, and asks the model for the characters' moves. The rules
// are the same engine's.
import { pokerEngine } from "../../../../shared/src/features/turn-games/strip-poker/engine.js";
import type { PokerMove, PokerState } from "../../../../shared/src/features/turn-games/strip-poker/types.js";
import { pokerActionToolManifest } from "../../../../shared/src/features/turn-games/strip-poker/tools.js";
import type { Player } from "./outcome.js";

export interface TableFiles {
  readText(path: string): Promise<string | null>;
  write(path: string, data: string): Promise<void>;
  remove(path: string): Promise<boolean>;
}

const pathOf = (chatId: string) => `tables/${encodeURIComponent(chatId)}.json`;

export function createTables(files: TableFiles) {
  const open = new Map<string, PokerState | null>();
  const queues = new Map<string, Promise<unknown>>();

  async function load(chatId: string): Promise<PokerState | null> {
    const known = open.get(chatId);
    if (known !== undefined) return known;
    const saved = await files.readText(pathOf(chatId));
    // Another call may have read or changed it in the meantime.
    if (open.has(chatId)) return open.get(chatId)!;
    const state = saved ? (JSON.parse(saved) as PokerState) : null;
    open.set(chatId, state);
    return state;
  }

  async function save(chatId: string, state: PokerState | null): Promise<void> {
    if (state) await files.write(pathOf(chatId), JSON.stringify(state));
    else await files.remove(pathOf(chatId));
    open.set(chatId, state);
  }

  /** Runs one change to a chat's table at a time. */
  function change<T>(chatId: string, work: () => Promise<T>): Promise<T> {
    const next = (queues.get(chatId) ?? Promise.resolve()).catch(() => undefined).then(work);
    const settled = next.then(
      () => undefined,
      () => undefined,
    );
    queues.set(chatId, settled);
    void settled.then(() => {
      if (queues.get(chatId) === settled) queues.delete(chatId);
    });
    return next;
  }

  return { load, save, change };
}

/** Asks for one character's move. A package's model call has no tools, so the move comes back as JSON. */
export function moveMessages(state: PokerState, seatId: string, player: Player | undefined, recent: string) {
  const view = pokerEngine.describeForModel(state, seatId);
  return [
    {
      role: "system" as const,
      content: [
        `You are ${state.seatNames[seatId] ?? seatId}, playing strip poker.`,
        player?.about ?? "",
        "",
        "Decide one move as this character would, from their temper, their nerve, how much they mind losing what they have on, and what has been said at the table. A legal move they would make beats the strongest one.",
      ].join("\n"),
    },
    {
      role: "user" as const,
      content: [
        ...(recent ? ["# The chat so far", recent, ""] : []),
        "# The table",
        view.boardSummary,
        "",
        view.instructions ?? "",
        "",
        `There is no tool to call here. Answer with JSON only: {"action":"${pokerActionToolManifest.parameters.properties.action.enum.join("|")}","amount":<number, for bet and raise>}.`,
      ].join("\n"),
    },
  ];
}

/** The state after a character's move: the one the model named if it is legal, else the engine's own safe move. */
export function applyBotMove(state: PokerState, seatId: string, parsed: unknown): PokerState {
  const named =
    parsed && typeof parsed === "object" && typeof (parsed as { action?: unknown }).action === "string"
      ? pokerEngine.parseToolCall(pokerActionToolManifest.name, parsed as Record<string, unknown>)
      : null;
  const moves: PokerMove[] = [...(named ? [named] : []), pokerEngine.pickFallbackMove(state, seatId)];
  for (const move of moves) {
    const result = pokerEngine.applyMove(state, seatId, move);
    if (result.ok) return result.state;
  }
  throw new Error(`No legal move for ${seatId}.`);
}

/** What the roleplay's own replies are told about the table beside the scene. `seatId`: the one character replying. */
export function tableContext(state: PokerState, seatId: string | null): string {
  const seated = seatId !== null && state.seatOrder.includes(seatId);
  return [
    "# The strip poker game in this scene",
    seated ? pokerEngine.participantSummary(state, seatId) : pokerEngine.spectatorSummary(state),
    "",
    "The game is part of the scene, but a board beside the chat plays it. Follow what the user writes and let the game be there as it would be for people sitting around a table. " +
      "Do not deal, bet, fold, show cards or decide a hand in your reply: the board does that and tells you. " +
      "What everyone wears is listed above. For the game nobody takes off, loses or puts back on anything until the board says so; clothing in the pot is still worn. " +
      "Never quote these notes or their numbers, and never give away anyone's cards.",
  ].join("\n");
}
