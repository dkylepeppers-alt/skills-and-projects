// StripPokerBoard — Poker's table (PokerBoard, Poker 1.0.10) with every player's clothing on it
// A real React component driven by the poker-game store (fed by
// turn_game_state_patch SSE + an initial fetch). Renders the community cards,
// every seat around the table, the viewer's own hole cards, a betting action
// bar, and a recap after each hand. Cards are pure CSS (no image assets), matching
// the visual language of ChessBoard / UnoBoard.
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronUp, ImageIcon, X } from "lucide-react";
import type { PokerMove, PokerStreet } from "../../../../shared/src/features/turn-games/strip-poker/types";
import { useChatStore } from "../../stores/chat.store";
import { useStripPokerGameStore } from "../../stores/strip-poker-game.store";
import {
  useDrawStripPokerPicture,
  useHandFollowUp,
  useIsRoleplay,
  useResignStripPoker,
  useStripPokerMoment,
  useStripPokerPicturePrompt,
  useTablePictures,
  useStripPokerMove,
  useStripPokerState,
  useTableTurns,
} from "../../hooks/use-strip-poker";
import { StripPokerSetup } from "./StripPokerSetup";

interface Props {
  chatId: string;
}

interface CardLike {
  rank: number;
  suit: string;
}

const SUIT_SYMBOL: Record<string, string> = { c: "♣", d: "♦", h: "♥", s: "♠" };
const SUIT_NAME: Record<string, string> = { c: "clubs", d: "diamonds", h: "hearts", s: "spades" };
const RED_SUITS = new Set(["h", "d"]);

const RANK_CODE: Record<number, string> = {
  2: "2",
  3: "3",
  4: "4",
  5: "5",
  6: "6",
  7: "7",
  8: "8",
  9: "9",
  10: "T",
  11: "J",
  12: "Q",
  13: "K",
  14: "A",
};

// Slightly friendlier than the raw "T" notation used in compact card codes.
const RANK_GLYPH: Record<string, string> = { T: "10" };

const RANK_NAME: Record<string, string> = {
  "2": "two",
  "3": "three",
  "4": "four",
  "5": "five",
  "6": "six",
  "7": "seven",
  "8": "eight",
  "9": "nine",
  T: "ten",
  J: "jack",
  Q: "queen",
  K: "king",
  A: "ace",
};

const STREET_LABEL: Record<PokerStreet, string> = {
  preflop: "Preflop",
  flop: "Flop",
  turn: "Turn",
  river: "River",
};

/** Compact two-character code, e.g. "Ah", matching the server's `cardCode()`. */
function codeFromCard(card: CardLike): string {
  return `${RANK_CODE[card.rank] ?? "?"}${card.suit}`;
}

function cardLabelFromCode(code: string): string {
  const rank = code.slice(0, -1);
  const suit = code.slice(-1);
  const rankName = RANK_NAME[rank] ?? rank;
  const capitalized = rankName.charAt(0).toUpperCase() + rankName.slice(1);
  return `${capitalized} of ${SUIT_NAME[suit] ?? suit}`;
}

// card face

function CardFace({
  code,
  size = "md",
  highlight = false,
}: {
  code?: string | null;
  size?: "sm" | "md" | "lg" | "xl";
  highlight?: boolean;
}) {
  const dims = {
    sm: "h-9 w-6 text-[0.6rem]",
    md: "h-12 w-8 text-xs",
    lg: "h-16 w-11 text-base",
    xl: "h-20 w-14 text-xl",
  }[size];

  if (!code) {
    return (
      <div
        className={`${dims} shrink-0 rounded-md border-2 border-dashed border-[var(--border)] bg-[var(--muted)]/20`}
        aria-hidden="true"
      />
    );
  }

  const rank = code.slice(0, -1);
  const suit = code.slice(-1);
  const isRed = RED_SUITS.has(suit);
  const ring = highlight ? "ring-2 ring-amber-400" : "ring-1 ring-black/20";

  return (
    <div
      className={`relative flex ${dims} shrink-0 flex-col items-center justify-center gap-0 rounded-md bg-white shadow-sm ${ring}`}
      role="img"
      aria-label={cardLabelFromCode(code)}
    >
      <span className="font-extrabold leading-none" style={{ color: isRed ? "#c81e3a" : "#1c1c1c" }}>
        {RANK_GLYPH[rank] ?? rank}
      </span>
      <span className="leading-none" style={{ color: isRed ? "#c81e3a" : "#1c1c1c" }}>
        {SUIT_SYMBOL[suit] ?? suit}
      </span>
    </div>
  );
}

// action button

function ActionButton({
  children,
  onClick,
  disabled,
  highlight,
  ariaLabel,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  highlight?: boolean;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-label={ariaLabel}
      className={`rounded-lg px-3 py-1 text-sm font-medium transition-transform active:scale-95 disabled:opacity-40 ${
        highlight
          ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
          : "border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] hover:bg-[var(--muted)]"
      }`}
    >
      {children}
    </button>
  );
}

// clothing

/** What a seat still wears, what it has in the pot, and what it has lost, as one run of labels. */
function Clothing({ wearing, inPot, lost }: { wearing: string[]; inPot: string[]; lost: string[] }) {
  const chip = "rounded px-1 py-px";
  return (
    <ul className="mt-0.5 flex max-w-64 flex-wrap gap-0.5 text-[0.65rem] leading-tight">
      {wearing.map((item, i) => (
        <li key={`w${i}`} className={`${chip} bg-[var(--muted)]/40 text-[var(--foreground)]`}>
          {item}
        </li>
      ))}
      {inPot.map((item, i) => (
        <li key={`p${i}`} className={`${chip} bg-amber-500/15 font-semibold text-amber-600`} title="In the pot">
          {item}
          <span className="sr-only"> (in the pot)</span>
        </li>
      ))}
      {lost.map((item, i) => (
        <li key={`l${i}`} className={`${chip} text-[var(--muted-foreground)] line-through opacity-60`} title="Lost">
          {item}
          <span className="sr-only"> (lost)</span>
        </li>
      ))}
      {wearing.length + inPot.length + lost.length === 0 && (
        <li className="text-[var(--muted-foreground)]">no clothing listed</li>
      )}
    </ul>
  );
}

// pictures

/**
 * The picture's prompt, as the server would send it. Editable only when every card at the table states an adult age;
 * a covered table shows it as it is. `hand` hangs the picture on that hand's outcome message (a redraw).
 */
function IllustratePanel({
  chatId,
  gameId,
  hand,
  onClose,
}: {
  chatId: string;
  gameId: string;
  hand: number | null;
  onClose: () => void;
}) {
  const prompt = useStripPokerPicturePrompt(chatId, true);
  const draw = useDrawStripPokerPicture(chatId, gameId);
  const [text, setText] = useState<string | null>(null);
  const guarded = prompt.data?.guarded ?? true;
  const shown = text ?? prompt.data?.prompt ?? "";
  const edited = !guarded && text !== null && text.trim() !== (prompt.data?.prompt ?? "").trim();
  const result = draw.data?.picture;
  return (
    <div className="mb-2 space-y-1.5 rounded-lg border border-[var(--border)] bg-[var(--muted)]/25 p-2">
      <div className="flex items-center gap-2 text-xs font-semibold text-[var(--foreground)]">
        {hand === null ? "Illustrate the table" : `Redraw hand ${hand}`}
        <button type="button" onClick={onClose} className="ml-auto rounded p-0.5 hover:bg-[var(--muted)]" aria-label="Close">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      {prompt.isLoading && <p className="text-xs text-[var(--muted-foreground)]">Writing the prompt…</p>}
      {prompt.isError && <p className="text-xs text-[var(--destructive)]">The prompt could not be read.</p>}
      {prompt.data && (
        <>
          <textarea
            value={shown}
            readOnly={guarded}
            onChange={(e) => setText(e.target.value)}
            rows={6}
            aria-label="Picture prompt"
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] p-2 text-xs text-[var(--foreground)] read-only:opacity-80"
          />
          {guarded && (
            <p className="text-[0.7rem] text-[var(--muted-foreground)]">
              Covered table: give every card an age of 18 or over (the setup screen has a box for it) to edit the prompt.
            </p>
          )}
        </>
      )}
      <div className="flex items-center gap-2">
        <ActionButton
          highlight
          disabled={!prompt.data || draw.isPending}
          onClick={() => draw.mutate({ ...(edited ? { prompt: shown } : {}), ...(hand === null ? {} : { hand }) })}
        >
          {draw.isPending ? "Drawing…" : hand === null ? "Draw" : "Redraw"}
        </ActionButton>
        {result === "ready" && <span className="text-xs text-[var(--muted-foreground)]">Added to the chat.</span>}
        {(result === "failed" || draw.isError) && <span className="text-xs text-[var(--destructive)]">No picture this time.</span>}
        {result === "none" && <span className="text-xs text-[var(--muted-foreground)]">No image connection is set up.</span>}
      </div>
    </div>
  );
}

/**
 * A place right above the message box of a Roleplay chat. There the Engine puts a package's view beside the chat, which
 * squeezes it into a column; the message box's own column makes room for what is in it. Null until that column is found.
 */
function useRoleplayPlace(chatId: string, roleplay: boolean): HTMLElement | null {
  const [place, setPlace] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!roleplay) return;
    const host = document.createElement("div");
    const settle = () => {
      if (host.isConnected) return;
      const column = document.querySelector(".mari-roleplay-input-column");
      column?.prepend(host);
      setPlace(column ? host : null);
    };
    settle();
    // The Engine may draw the message box later, or anew.
    const observer = new MutationObserver(settle);
    observer.observe(document.querySelector('[data-component="ChatArea.Roleplay"]') ?? document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      host.remove();
      setPlace(null);
    };
  }, [chatId, roleplay]);
  return place;
}

/**
 * Makes /strippoker open the setup in a Roleplay chat. The Engine offers a game's command in Conversation chats only and
 * would send it as a message here, so it is taken out of the message box just before that.
 */
function useRoleplayCommand(chatId: string, roleplay: boolean, onCommand: () => void) {
  const run = useRef(onCommand);
  run.current = onCommand;
  useEffect(() => {
    if (!roleplay) return;
    const take = (event: Event) => {
      const box = document.querySelector<HTMLTextAreaElement>(".mari-roleplay-input-column textarea[data-chat-composer]");
      if (!box || box.dataset.chatId !== chatId || box.value.trim().toLowerCase() !== "/strippoker") return;
      event.preventDefault();
      event.stopPropagation();
      box.value = "";
      box.dispatchEvent(new Event("input", { bubbles: true }));
      run.current();
    };
    const onKey = (event: KeyboardEvent) => {
      const typing = event.target instanceof HTMLTextAreaElement && event.target.dataset.chatComposer !== undefined;
      if (typing && event.key === "Enter" && !event.shiftKey && !event.isComposing) take(event);
    };
    const onClick = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest(".mari-roleplay-input-column .mari-chat-send-btn")) take(event);
    };
    // On the way down, so before the Engine's own handlers.
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("click", onClick, true);
    };
  }, [chatId, roleplay]);
}

// component

/** The card colour with nothing showing through it: a theme may make it translucent. */
const SOLID_CARD = "linear-gradient(var(--card), var(--card)), var(--background)";

export function StripPokerBoard({ chatId }: Props) {
  const roleplay = useIsRoleplay(chatId);
  const place = useRoleplayPlace(chatId, roleplay);
  if (!roleplay) return <Board chatId={chatId} />;
  return place && createPortal(<Board chatId={chatId} />, place);
}

function Board({ chatId }: Props) {
  const current = useStripPokerGameStore((s) => s.current);
  const streaming = useChatStore((s) => s.isStreaming);
  const streamingChatId = useChatStore((s) => s.streamingChatId);
  const isStreaming = streaming && streamingChatId === chatId;
  const move = useStripPokerMove(chatId);
  const resign = useResignStripPoker(chatId);

  // Keep the table query active so package SSE invalidations refetch bot moves.
  const active = !!current && current.chatId === chatId;
  useStripPokerState(chatId);

  const view = active ? current : null;
  const roleplay = useIsRoleplay(chatId);
  const [setup, setSetup] = useState(false);
  // Done once the cards are dealt, or the setup would be back when the game ends.
  const dealt = view !== null;
  useEffect(() => {
    if (dealt) setSetup(false);
  }, [dealt]);
  // With a game on the table already, the command unfolds it.
  useRoleplayCommand(chatId, roleplay, () => (view ? setCollapsed(false) : setSetup(true)));
  const { stalled, retry } = useTableTurns(chatId, view, isStreaming);
  // The hand's outcome and reactions go into the chat before the next hand is dealt.
  const reacting = useHandFollowUp(chatId, view, isStreaming);
  const { drawing, failedHand } = useTablePictures(chatId, view?.config.gameId ?? "");
  const moment = useStripPokerMoment(chatId);
  // The Illustrate panel: null when shut, else the hand to redraw onto (or null inside for the table as it is).
  const [illustrate, setIllustrate] = useState<{ hand: number | null } | null>(null);
  const disabled = isStreaming || move.isPending || resign.isPending;
  const isMyTurn = !!view && view.status === "active" && view.currentSeatId === view.yourSeatId;

  const yourActions = view?.yourActions ?? null;
  const minFloor = yourActions ? (yourActions.canBet ? yourActions.minBet : yourActions.minRaiseTo) : 0;
  const maxTo = yourActions?.maxTo ?? 0;

  // The field holds a RAW string so partial entries survive typing (clamping on
  // every keystroke would snap "1" up to the minimum before "150" can be typed);
  // it is clamped into the legal range only on blur, quick-pick, and submit.
  const [betInput, setBetInput] = useState("0");
  // Folded down to the header line, so the conversation shows above the board.
  const [collapsed, setCollapsed] = useState(false);
  // Reset the bet/raise field only when a fresh DECISION POINT arrives (a new
  // hand, a new street, turn passing, or the legal bet/raise window moving) —
  // a stale amount from a prior street could exceed the new maxTo. Keyed off
  // those fields rather than the whole `view` so an unrelated state patch
  // can't wipe a partially typed amount mid-turn.
  useEffect(() => {
    if (!yourActions) return;
    setBetInput(String(minFloor));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view?.handNumber, view?.street, view?.currentSeatId, yourActions?.canBet, minFloor]);

  const clampBet = useMemo(
    () => (n: number) => Math.max(minFloor, Math.min(maxTo, Math.floor(Number.isFinite(n) ? n : minFloor))),
    [minFloor, maxTo],
  );
  const betAmount = clampBet(Number(betInput));

  if (!view) return setup ? <StripPokerSetup chatId={chatId} open onClose={() => setSetup(false)} /> : null;

  const submit = (m: PokerMove) => {
    if (disabled) return;
    move.mutate({ move: m });
  };

  const submitBetOrRaise = () => {
    if (disabled || !yourActions) return;
    if (yourActions.canBet) submit({ type: "bet", amount: betAmount });
    else if (yourActions.canRaise) submit({ type: "raise", toAmount: betAmount });
  };

  const currentSeat = view.seats.find((s) => s.seatId === view.currentSeatId) ?? null;
  const winnerSeat = view.winnerSeatId ? view.seats.find((s) => s.seatId === view.winnerSeatId) : null;
  const potHalf = Math.floor(view.potTotal / 2);
  const noChips = view.config.chipMode === "none";
  const potItems = view.seats.flatMap((s) => s.inPot);
  const outcome = view.lastOutcome;
  const nameOf = (seatId: string) => view.seats.find((s) => s.seatId === seatId)?.displayName ?? seatId;
  /** An amount as this table counts it: chips, or articles of clothing without chips. */
  const amount = (n: number) => (noChips ? `${n} ${n === 1 ? "article" : "articles"}` : `${n}`);
  // The Illustrator comes back once the game has really ended.
  const endGame = () => resign.mutate(undefined, { onSuccess: () => void moment("end") });

  return (
    <div className={`${roleplay ? "" : "mx-2 "}mb-1 rounded-xl border border-[var(--border)] bg-[var(--card)] p-2 shadow-sm`}
      // In a roleplay the board lies over the chat, and a theme's card colour may let the text through.
      style={roleplay ? { background: SOLID_CARD } : undefined}
    >
      {/* Header: hand/street/blinds + pot chip + turn indicator + end control */}
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-[var(--muted-foreground)]">
        <span className="font-semibold text-[var(--foreground)]">
          Strip Poker — Hand #{view.handNumber} · {STREET_LABEL[view.street]}
          {noChips ? "" : ` · Blinds ${view.blinds.smallBlind}/${view.blinds.bigBlind} · Item ${view.config.itemValue}`}
        </span>
        {(!noChips || potItems.length > 0) && (
          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[0.7rem] font-semibold text-amber-600">
            Pot {[...(noChips ? [] : [view.potTotal]), ...(potItems.length ? [potItems.join(", ")] : [])].join(" · ")}
          </span>
        )}
        <div className="ml-auto flex items-center gap-2">
          {drawing && <span className="animate-pulse">drawing…</span>}
          {!drawing && failedHand !== null && (
            <button
              type="button"
              onClick={() => {
                setCollapsed(false);
                setIllustrate({ hand: failedHand });
              }}
              className="rounded px-1.5 py-0.5 text-amber-600 hover:bg-[var(--muted)]"
              title={`The picture for hand ${failedHand} didn't come through`}
            >
              Redraw
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setCollapsed(false);
              setIllustrate((open) => (open ? null : { hand: null }));
            }}
            className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--muted)] active:scale-90"
            title="Illustrate the table"
            aria-label="Illustrate the table"
          >
            <ImageIcon className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setCollapsed((value) => !value)}
            className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--muted)] active:scale-90"
            title={collapsed ? "Show the table" : "Fold the table down"}
            aria-label={collapsed ? "Show the table" : "Fold the table down"}
            aria-expanded={!collapsed}
          >
            {collapsed ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
          {stalled && (
            <button type="button" onClick={retry} className="rounded px-1.5 py-0.5 text-amber-600 hover:bg-[var(--muted)]">
              Try the move again
            </button>
          )}
          {view.status === "active" && !stalled && (
            <span className={isMyTurn ? "font-semibold text-[var(--primary)] animate-pulse" : ""}>
              {isMyTurn ? "Your turn" : `${currentSeat?.displayName ?? "…"} is thinking…`}
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              if (view.status === "finished" || window.confirm("End this strip poker game?")) endGame();
            }}
            className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--muted)] active:scale-90"
            title={view.status === "finished" ? "Close" : "End game"}
            aria-label={view.status === "finished" ? "Close game" : "End game"}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Everything below the header scrolls inside a capped height, so the chat above stays in view. An inline style: the
          Engine's stylesheet has only the classes that the Engine itself uses. */}
      {!collapsed && (
      <div className="overflow-y-auto overscroll-contain" style={{ maxHeight: "50dvh" }}>
      {illustrate && (
        <IllustratePanel
          key={illustrate.hand ?? "table"}
          chatId={chatId}
          gameId={view.config.gameId}
          hand={illustrate.hand}
          onClose={() => setIllustrate(null)}
        />
      )}
      {/* Finished banner + final stacks */}
      {view.status === "finished" && (
        <>
          <div className="mb-1.5 rounded-lg bg-[var(--primary)]/10 px-3 py-2 text-center text-sm font-semibold text-[var(--primary)]">
            {winnerSeat ? `🏆 ${winnerSeat.displayName} wins the game!` : "Game over"}
          </div>
          <div className="mb-2 flex flex-wrap justify-center gap-x-3 gap-y-0.5 text-[0.7rem] text-[var(--muted-foreground)]">
            {view.seats.map((s) => (
              <span key={s.seatId}>
                {s.displayName}: {noChips ? "" : `${s.stack} chips, `}
                {s.wearing.length} {s.wearing.length === 1 ? "item" : "items"} left
              </span>
            ))}
          </div>
        </>
      )}

      {/* Community cards */}
      <div className="mx-auto mb-2 flex items-center justify-center gap-1.5">
        {Array.from({ length: 5 }, (_, i) => (
          <CardFace key={i} code={view.communityCodes[i]} size="lg" />
        ))}
      </div>

      {/* Showdown recap */}
      {view.status !== "active" && view.handResults && (
        <div className="mt-2 space-y-2 rounded-lg border border-[var(--border)] bg-[var(--muted)]/25 p-2">
          <div className="text-xs font-semibold text-[var(--foreground)]">Hand {view.handNumber}</div>
          {view.handResults.reveals.length > 0 && (
            <div className="space-y-1.5">
              {view.handResults.reveals.map((reveal) => {
                const seat = view.seats.find((s) => s.seatId === reveal.seatId);
                return (
                  <div key={reveal.seatId} className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="w-24 shrink-0 truncate font-medium text-[var(--foreground)]">
                      {seat?.displayName ?? reveal.seatId}
                    </span>
                    <div className="flex gap-1">
                      {reveal.holeCards.map((card, i) => {
                        const code = codeFromCard(card);
                        return <CardFace key={i} code={code} size="sm" highlight={reveal.bestFiveCodes.includes(code)} />;
                      })}
                    </div>
                    <span className="text-[var(--muted-foreground)]">{reveal.label}</span>
                  </div>
                );
              })}
            </div>
          )}
          <div className="space-y-0.5">
            {view.handResults.potAwards.map((award, i) => {
              const seat = view.seats.find((s) => s.seatId === award.seatId);
              return (
                <div key={i} className="text-xs text-[var(--foreground)]">
                  {seat?.displayName ?? award.seatId}{" "}
                  {noChips
                    ? "wins the hand"
                    : award.uncalled
                      ? `takes back an uncalled ${award.amount}`
                      : `wins ${award.amount} (${award.label}${award.chips === award.amount ? "" : `, ${award.chips} in chips`})`}
                </div>
              );
            })}
            {outcome?.lost.map((loss) => (
              <div key={loss.seatId} className="text-xs font-semibold text-amber-600">
                {nameOf(loss.seatId)} loses {loss.items.join(", ")}
              </div>
            ))}
            {outcome?.outSeatIds.map((seatId) => (
              <div key={seatId} className="text-xs text-[var(--muted-foreground)]">
                {nameOf(seatId)} is out of the game
              </div>
            ))}
          </div>
          {failedHand !== null && outcome && failedHand === outcome.handNumber && (
            <div className="flex items-center gap-2 text-xs text-[var(--muted-foreground)]">
              The picture for this hand didn't come through.
              <ActionButton onClick={() => setIllustrate({ hand: outcome.handNumber })}>Redraw</ActionButton>
            </div>
          )}
          {yourActions?.canNextHand && (
            <ActionButton highlight disabled={disabled || reacting} onClick={() => submit({ type: "next_hand" })}>
              {reacting ? "Reacting…" : "Next hand"}
            </ActionButton>
          )}
        </div>
      )}

      {/* Your hole cards + hand label */}
      {view.yourSeatId && (
        <div className="mb-2 flex items-center gap-3 rounded-lg bg-[var(--muted)]/25 p-2">
          <div className="flex gap-1.5">
            <CardFace code={view.yourHoleCards[0]?.code} size="xl" />
            <CardFace code={view.yourHoleCards[1]?.code} size="xl" />
          </div>
          <div className="leading-tight">
            <div className="text-[0.7rem] text-[var(--muted-foreground)]">Your hand</div>
            {view.yourHandLabel && (
              <div className="text-sm font-semibold text-[var(--foreground)]">{view.yourHandLabel}</div>
            )}
          </div>
        </div>
      )}

      {/* Seats, in table order */}
      <div className="mb-2 flex flex-wrap items-center gap-2">
        {view.seats.map((seat) => {
          const isYou = seat.seatId === view.yourSeatId;
          const isDealingChar = !!view.dealerCharacterId && seat.seatId === view.dealerCharacterId;
          const dim = seat.busted ? "opacity-35" : seat.folded ? "opacity-50" : "";
          return (
            <div
              key={seat.seatId}
              className={`rounded-lg px-1.5 py-1 ${dim} ${
                seat.isCurrent
                  ? "ring-2 ring-[var(--primary)] animate-pulse"
                  : isYou
                    ? "ring-1 ring-[var(--border)]"
                    : "ring-1 ring-transparent"
              }`}
            >
              <div className="flex items-center gap-1 text-xs font-medium text-[var(--foreground)]">
                <span className="truncate">{seat.displayName}</span>
                {seat.isButton && (
                  <span
                    className="rounded-full bg-[var(--foreground)]/10 px-1 text-[0.6rem] font-bold text-[var(--foreground)]"
                    title="Dealer button"
                    aria-label="Dealer button"
                  >
                    D
                  </span>
                )}
                {seat.isSmallBlind && (
                  <span className="text-[0.6rem] font-semibold text-[var(--muted-foreground)]" title="Small blind">
                    SB
                  </span>
                )}
                {seat.isBigBlind && (
                  <span className="text-[0.6rem] font-semibold text-[var(--muted-foreground)]" title="Big blind">
                    BB
                  </span>
                )}
                {isDealingChar && (
                  <span className="text-[0.65rem]" title={`${seat.displayName} is dealing`} aria-label={`${seat.displayName} is dealing`}>
                    🎴
                  </span>
                )}
              </div>
              <div className="text-[0.7rem] text-[var(--muted-foreground)]">
                {!noChips && <span>{seat.stack} chips</span>}
                {seat.streetBet > 0 && !noChips && <span> · bet {seat.streetBet}</span>}
                {seat.folded && <span> · folded</span>}
                {seat.allIn && <span> · all in</span>}
                {seat.busted && <span> · out</span>}
              </div>
              <Clothing wearing={seat.wearing} inPot={seat.inPot} lost={seat.lost} />
            </div>
          );
        })}
      </div>

      {/* Action bar, in reach however far the table is scrolled */}
      {isMyTurn && !disabled && (
        <div className="flex flex-wrap items-center gap-2 py-1" style={{ position: "sticky", bottom: 0, background: SOLID_CARD }}>
          {yourActions?.canFold && <ActionButton onClick={() => submit({ type: "fold" })}>Fold</ActionButton>}
          {yourActions?.canCheck && <ActionButton onClick={() => submit({ type: "check" })}>Check</ActionButton>}
          {yourActions?.canCall && (
            <ActionButton onClick={() => submit({ type: "call" })}>
              Call {amount(yourActions.callAmount)}
              {yourActions.callItems.length > 0 && ` (${yourActions.callItems.join(", ")})`}
            </ActionButton>
          )}
          {yourActions?.canAllIn && (
            <ActionButton highlight ariaLabel="Go all in" onClick={() => submit({ type: "all_in" })}>
              All in
            </ActionButton>
          )}
          {(yourActions?.canBet || yourActions?.canRaise) && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--border)] p-1.5">
              <input
                type="number"
                min={minFloor}
                max={maxTo}
                value={betInput}
                onChange={(e) => setBetInput(e.target.value)}
                onBlur={() => setBetInput(String(betAmount))}
                aria-label={yourActions?.canBet ? "Bet amount" : "Raise amount"}
                className="w-20 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-sm text-[var(--foreground)]"
              />
              <button
                type="button"
                onClick={() => setBetInput(String(clampBet(minFloor)))}
                className="rounded px-1.5 py-1 text-xs text-[var(--muted-foreground)] hover:bg-[var(--muted)]"
              >
                Min
              </button>
              {!noChips && (
                <>
              <button
                type="button"
                onClick={() => setBetInput(String(clampBet(potHalf)))}
                className="rounded px-1.5 py-1 text-xs text-[var(--muted-foreground)] hover:bg-[var(--muted)]"
              >
                ½ pot
              </button>
              <button
                type="button"
                onClick={() => setBetInput(String(clampBet(view.potTotal)))}
                className="rounded px-1.5 py-1 text-xs text-[var(--muted-foreground)] hover:bg-[var(--muted)]"
              >
                Pot
              </button>
                </>
              )}
              {yourActions && yourActions.chipsTo >= minFloor && yourActions.chipsTo < maxTo && (
                <button
                  type="button"
                  onClick={() => setBetInput(String(clampBet(yourActions.chipsTo)))}
                  className="rounded px-1.5 py-1 text-xs text-[var(--muted-foreground)] hover:bg-[var(--muted)]"
                  title="The most you can bet without putting up clothing"
                >
                  All chips
                </button>
              )}
              <button
                type="button"
                onClick={() => setBetInput(String(clampBet(maxTo)))}
                className="rounded px-1.5 py-1 text-xs text-[var(--muted-foreground)] hover:bg-[var(--muted)]"
              >
                All-in
              </button>
              <ActionButton highlight onClick={submitBetOrRaise}>
                {yourActions?.canBet ? `Bet ${amount(betAmount)}` : `Raise to ${amount(betAmount)}`}
              </ActionButton>
              {yourActions && !noChips && betAmount > yourActions.chipsTo && (
                <span className="text-xs text-amber-600">puts up clothing</span>
              )}
            </div>
          )}
        </div>
      )}

      {/* Last action ticker + recent log */}
      {view.status !== "finished" && (view.lastAction || view.recentLog.length > 0) && (
        <div className="mt-1.5 space-y-0.5 text-[0.7rem] text-[var(--muted-foreground)]">
          {view.lastAction && (
            <div className="truncate">
              {view.seats.find((s) => s.seatId === view.lastAction!.seatId)?.displayName ?? "—"} {view.lastAction.summary}
            </div>
          )}
          {view.recentLog.length > 0 && (
            <ul className="space-y-0.5">
              {view.recentLog.slice(-4).map((entry, i) => (
                <li key={i} className="truncate opacity-70">
                  {entry.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      </div>
      )}
    </div>
  );
}
