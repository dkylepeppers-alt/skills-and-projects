// Hook: Turn-Game (Strip Poker) API, made by the shared turn-game hooks (turn-game-hooks.ts) as Poker's is, plus the
// package's own routes: the players' starting clothes, and what follows each hand.
import { useEffect, useRef, useState } from "react";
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
    onSuccess: () => qc.invalidateQueries({ queryKey: ["strip-poker", "seats", chatId] }),
  });
}

/** Tells the server a game started or ended here, so the Illustrator is paused for it and put back after. */
export function postStripPokerMoment(chatId: string, moment: "start" | "end") {
  return api.post(`/strip-poker/${encodeURIComponent(chatId)}/game/${moment}`).catch(() => null);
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
export type PictureState = "drawing" | "ready" | "failed" | "none";

export function useHandFollowUp(
  chatId: string,
  view: PokerPublicView | null,
  isStreaming: boolean,
): { reacting: boolean; picture: PictureState | null } {
  const qc = useQueryClient();
  const over = view !== null && view.status !== "active";
  const hand = over ? (view.lastOutcome?.handNumber ?? null) : null;
  const gameId = view?.config.gameId ?? "";
  const [busy, setBusy] = useState(false);
  const [picture, setPicture] = useState<{ key: string; state: PictureState } | null>(null);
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
      if (alive) setPicture({ key, state: "drawing" });
      const drawn = await api.get<{ picture: PictureState }>(`${base}/${gameId}/${hand}/picture`).catch(() => null);
      if (alive) setPicture({ key, state: drawn?.picture ?? "failed" });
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

  const key = `${chatId}:${gameId}:${hand}`;
  return { reacting: busy, picture: picture?.key === key ? picture.state : null };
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
export function useDrawStripPokerPicture(chatId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { prompt?: string; hand?: number }) =>
      api.post<{ picture: PictureState }>(`/strip-poker/${encodeURIComponent(chatId)}/picture`, body),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: chatKeys.messageCount(chatId) });
      return qc.invalidateQueries({ queryKey: chatKeys.messages(chatId) });
    },
  });
}
