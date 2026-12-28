// Hook: Turn-Game (Strip Poker) API, made by the shared turn-game hooks (turn-game-hooks.ts) as Poker's is, plus the
// package's own routes: the players' starting clothes, and what follows each hand.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { PokerConfig, PokerMove, PokerPublicView } from "../../../shared/src/features/turn-games/strip-poker/types";
import { api } from "../lib/api-client";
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
  announcements: "while-playing",
});

export const useStripPokerState = stripPoker.useGameState;
export const useStartStripPoker = stripPoker.useStart;
export const useStripPokerMove = stripPoker.useMove;
export const useResignStripPoker = stripPoker.useResign;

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
