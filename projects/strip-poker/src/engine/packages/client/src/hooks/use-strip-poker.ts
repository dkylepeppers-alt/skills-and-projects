// Hook: Turn-Game (Strip Poker) API, made by the shared turn-game hooks (turn-game-hooks.ts) as Poker's is, plus the
// package's own routes: the players' starting clothes, the table talk, what follows each hand, and the whole table in a
// Roleplay chat, where the Engine plays no turn games.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { PokerConfig, PokerMove, PokerPublicView } from "../../../shared/src/features/turn-games/strip-poker/types";
import { api } from "../lib/api-client";
import { useChatStore } from "../stores/chat.store";
import { useStripPokerGameStore } from "../stores/strip-poker-game.store";
import { createTurnGameHooks } from "./turn-game-hooks";
import { chatKeys } from "./use-chats";

export interface StartStripPokerBody {
  gameType: "strip-poker";
  config?: Partial<PokerConfig>;
  botCharacterIds: string[];
  humanFirst?: boolean;
}

const stripPoker = createTurnGameHooks<PokerPublicView, PokerMove, StartStripPokerBody>({
  gameType: "strip-poker",
  store: useStripPokerGameStore,
  startError: "Failed to start the game",
  moveError: "Illegal move",
});

/** Whether the open chat is a Roleplay chat, whose table the package keeps itself. */
export const useIsRoleplay = (chatId: string) =>
  useChatStore((s) => s.activeChat?.id === chatId && s.activeChat.mode === "roleplay");

const tablePath = (chatId: string, part: string) => `/strip-poker/${encodeURIComponent(chatId)}/table/${part}`;
const tableKey = (chatId: string) => ["strip-poker", "table", chatId];
type TableAnswer = { view: PokerPublicView | null };
const showTable = (chatId: string, { view }: TableAnswer) => {
  const store = useStripPokerGameStore.getState();
  if (view) store.setView(view, chatId);
  else store.clearView(chatId);
};

// Each of these takes the Engine's route in a Conversation chat and the package's own in a Roleplay chat.

export function useStripPokerState(chatId: string) {
  const roleplay = useIsRoleplay(chatId);
  stripPoker.useGameState(roleplay ? null : chatId);
  useQuery({
    queryKey: tableKey(chatId),
    enabled: roleplay,
    staleTime: 0,
    retry: false,
    queryFn: async () => {
      const answer = await api.get<TableAnswer>(tablePath(chatId, "state"));
      showTable(chatId, answer);
      return answer;
    },
  });
}

/** One change to a roleplay's table. */
function useTableChange<B>(chatId: string, part: "start" | "move" | "resign", failed: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: B) => api.post<TableAnswer>(tablePath(chatId, part), body ?? {}),
    onSuccess: (answer) => {
      showTable(chatId, { view: answer.view ?? null });
      // The server paused the Illustrator, or put it back (see useStripPokerMoment).
      if (part !== "move") void qc.invalidateQueries({ queryKey: chatKeys.detail(chatId) });
    },
    onError: (error: unknown) => void toast.error(error instanceof Error ? error.message : failed),
  });
}

export function useStartStripPoker(chatId: string) {
  const engine = stripPoker.useStart(chatId);
  const own = useTableChange<StartStripPokerBody>(chatId, "start", "Failed to start the game");
  return useIsRoleplay(chatId) ? own : engine;
}

export function useStripPokerMove(chatId: string) {
  const engine = stripPoker.useMove(chatId);
  const own = useTableChange<{ move: PokerMove }>(chatId, "move", "Illegal move");
  return useIsRoleplay(chatId) ? own : engine;
}

export function useResignStripPoker(chatId: string) {
  const engine = stripPoker.useResign(chatId);
  const own = useTableChange<void>(chatId, "resign", "Failed to end the game");
  return useIsRoleplay(chatId) ? own : engine;
}

export interface StripPokerSeat {
  seatId: string;
  human: boolean;
  name: string;
  /** The card gives an age under 18: this one can't sit down. */
  minor: boolean;
  /** The card states no adult age, so pictures keep this player under the blanket. */
  blanket: boolean;
  /** The active Wardrobe outfit's name, or null without one. */
  outfit: string | null;
  items: string[];
}

/** Saves an age into a seat's card, then reads the seats again. */
export function useSaveStripPokerAge(chatId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ seatId, age }: { seatId: string; age: number }) =>
      api.post(`/strip-poker/${encodeURIComponent(chatId)}/seats/${encodeURIComponent(seatId)}/age`, { age }),
    // Set the mark in place: reading the seats again would guess the unedited clothes again.
    onSuccess: (_answer, { seatId }) =>
      qc.setQueryData<{ seats: StripPokerSeat[] }>(["strip-poker", "seats", chatId], (current) =>
        current ? { seats: current.seats.map((seat) => (seat.seatId === seatId ? { ...seat, blanket: false } : seat)) } : current,
      ),
  });
}

/**
 * Tells the server a game started or ended here, so the Illustrator is paused for it and put back after, then reads the
 * chat again: Chat Settings would otherwise save its stale agent list over the change.
 */
export function useStripPokerMoment(chatId: string) {
  const qc = useQueryClient();
  return useCallback(
    async (moment: "start" | "end") => {
      await api.post(`/strip-poker/${encodeURIComponent(chatId)}/game/${moment}`).catch(() => null);
      await qc.invalidateQueries({ queryKey: chatKeys.detail(chatId) });
    },
    [chatId, qc],
  );
}

export type PictureState = "drawing" | "ready" | "failed" | "none";

// Every picture of every table, by `chatId:gameId:hand` (or `:manual-N`), for as long as the page is open: a picture
// outlives the hand it was asked for, which is over long before it is drawn.
const pictures = new Map<string, PictureState>();
const pictureListeners = new Set<() => void>();
let pictureVersion = 0;
let manualDraws = 0;
function setPicture(key: string, state: PictureState) {
  pictures.set(key, state);
  pictureVersion += 1;
  for (const listener of pictureListeners) listener();
}
const subscribePictures = (listener: () => void) => {
  pictureListeners.add(listener);
  return () => void pictureListeners.delete(listener);
};

/** Whether any picture of this game is being drawn, and the last hand whose picture failed (for Redraw). */
export function useTablePictures(chatId: string, gameId: string): { drawing: boolean; failedHand: number | null } {
  useSyncExternalStore(subscribePictures, () => pictureVersion);
  const prefix = `${chatId}:${gameId}:`;
  let drawing = false;
  let failedHand: number | null = null;
  for (const [key, state] of pictures) {
    if (!key.startsWith(prefix)) continue;
    if (state === "drawing") drawing = true;
    const hand = Number(key.slice(prefix.length));
    if (state === "failed" && Number.isInteger(hand)) failedHand = Math.max(failedHand ?? hand, hand);
  }
  return { drawing, failedHand };
}

export function useStripPokerSeats(chatId: string, open: boolean) {
  return useQuery({
    queryKey: ["strip-poker", "seats", chatId],
    enabled: open && !!chatId,
    // The outfit may have changed since the last game.
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
    queryFn: () => api.get<{ seats: StripPokerSeat[] }>(`/strip-poker/${encodeURIComponent(chatId)}/seats`),
  });
}

const RETRY_MS = 1500;
const MAX_TRIES = 20;

/**
 * Has the server post each finished hand's outcome, reactions and picture, and shows them as they arrive. Returns true
 * while the characters are still reacting, so the next hand waits for them; the picture holds nothing up.
 */
export function useHandFollowUp(chatId: string, view: PokerPublicView | null, isStreaming: boolean): boolean {
  const qc = useQueryClient();
  const over = view !== null && view.status !== "active";
  const hand = over ? (view.lastOutcome?.handNumber ?? null) : null;
  const gameId = view?.config.gameId ?? "";
  const [busy, setBusy] = useState(false);
  const asked = useRef("");

  useEffect(() => {
    const key = `${chatId}:${gameId}:${hand}`;
    if (hand === null || isStreaming || asked.current === key) return;
    let alive = true;
    const base = `/strip-poker/${encodeURIComponent(chatId)}/hands`;
    const refresh = () => {
      void qc.invalidateQueries({ queryKey: chatKeys.messageCount(chatId) });
      return qc.invalidateQueries({ queryKey: chatKeys.messages(chatId) });
    };
    // The recap makes the board taller when a hand ends, so the chat no longer counts as scrolled down and would leave
    // the new messages under the board.
    const showNewest = async () => {
      await refresh();
      requestAnimationFrame(() => {
        const chat = alive ? document.querySelector("[data-chat-scroll]") : null;
        chat?.scrollTo({ top: chat.scrollHeight, behavior: "smooth" });
      });
    };
    const follow = async () => {
      setBusy(true);
      try {
        for (let attempt = 1; alive; attempt++) {
          try {
            await api.post(`${base}/${hand}`);
            break;
          } catch (error) {
            // 409 while the bot loop still holds the chat.
            if ((error as { status?: number }).status !== 409 || attempt >= MAX_TRIES) return;
            await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
          }
        }
        if (!alive) return;
        asked.current = key;
        await showNewest();
        await api.get(`${base}/${gameId}/${hand}/reactions`).catch(() => null);
        await showNewest();
      } finally {
        if (alive) setBusy(false);
      }
      // Kept past this hand: the next one is often dealt before the picture comes.
      setPicture(key, "drawing");
      const drawn = await api.get<{ picture: PictureState }>(`${base}/${gameId}/${hand}/picture`).catch(() => null);
      setPicture(key, drawn?.picture ?? "failed");
      void refresh();
    };
    // Let the bot loop's request start first when the last move of the hand queued dealer lines.
    const timer = setTimeout(() => void follow(), 400);
    return () => {
      alive = false;
      clearTimeout(timer);
      setBusy(false);
    };
  }, [chatId, gameId, hand, isStreaming, qc]);

  return busy;
}

/**
 * What happens between the user's turns: the table talk, and in a Roleplay chat the characters' moves, one after the
 * other (in a Conversation chat the Engine plays those). `stalled` when a character's move didn't come through.
 */
export function useTableTurns(chatId: string, view: PokerPublicView | null, isStreaming: boolean) {
  const qc = useQueryClient();
  const roleplay = useIsRoleplay(chatId);
  const [stalled, setStalled] = useState(false);
  const [tries, setTries] = useState(0);
  const playing = view?.status === "active" && !isStreaming;
  const botTurn = playing && view.currentSeatId !== null && view.currentSeatId !== view.yourSeatId;
  // In a Conversation chat a character's turn means that the Engine is about to play it.
  const moment =
    playing && (roleplay || !botTurn)
      ? [view.config.gameId, view.handNumber, view.street, view.currentSeatId, view.potTotal, view.lastAction?.seatId, view.lastAction?.summary].join(":")
      : null;

  useEffect(() => {
    if (moment === null) return;
    let alive = true;
    const base = `/strip-poker/${encodeURIComponent(chatId)}`;
    const next = async () => {
      setStalled(false);
      const talk = await api.post<{ posted: boolean }>(`${base}/talk`).catch(() => null);
      if (talk?.posted) {
        void qc.invalidateQueries({ queryKey: chatKeys.messageCount(chatId) });
        await qc.invalidateQueries({ queryKey: chatKeys.messages(chatId) });
      }
      if (!alive || !roleplay || !botTurn) return;
      try {
        const answer = await api.post<TableAnswer>(tablePath(chatId, "bot"));
        if (alive) showTable(chatId, answer);
      } catch {
        if (alive) setStalled(true);
      }
    };
    // A moment's grace, so a view that is replaced at once asks only once.
    const timer = setTimeout(() => void next(), 150);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [chatId, moment, botTurn, roleplay, tries, qc]);

  return { stalled, retry: () => setTries((n) => n + 1) };
}

/** The prompt the next picture of this table would be sent with, and whether it is kept covered (not editable). */
export function useStripPokerPicturePrompt(chatId: string, open: boolean) {
  return useQuery({
    queryKey: ["strip-poker", "picture-prompt", chatId],
    enabled: open && !!chatId,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
    queryFn: () => api.get<{ prompt: string; guarded: boolean }>(`/strip-poker/${encodeURIComponent(chatId)}/picture/prompt`),
  });
}

/** Draws the table now: onto a finished hand's message when `hand` is given, else as a message of its own. */
export function useDrawStripPokerPicture(chatId: string, gameId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: { prompt?: string; hand?: number }) => {
      const key = `${chatId}:${gameId}:manual-${++manualDraws}`;
      setPicture(key, "drawing");
      try {
        const answer = await api.post<{ picture: PictureState }>(`/strip-poker/${encodeURIComponent(chatId)}/picture`, body);
        // A redraw that came through clears that hand's failure.
        if (body.hand !== undefined && answer.picture === "ready") setPicture(`${chatId}:${gameId}:${body.hand}`, "ready");
        return answer;
      } finally {
        pictures.delete(key);
        setPicture(`${chatId}:${gameId}:done`, "none");
      }
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: chatKeys.messageCount(chatId) });
      return qc.invalidateQueries({ queryKey: chatKeys.messages(chatId) });
    },
  });
}
