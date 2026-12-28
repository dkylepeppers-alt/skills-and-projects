// StripPokerSetup — game configuration modal
// Poker's setup (PokerSetup, Poker 1.0.10) plus the three ways to play and every player's starting clothes, which are
// read from the Wardrobe and can be changed here before the first hand. Changes stay in this game.
import { useState } from "react";
import { Spade, X } from "lucide-react";
import {
  DEFAULT_ITEM_BIG_BLINDS,
  DEFAULT_POKER_CONFIG,
  MAX_CLOTHING_ITEM_CHARS,
  MAX_CLOTHING_ITEMS,
  type ChipMode,
  type DrawWhen,
  type ReactWho,
  type TableTalk,
} from "../../../../shared/src/features/turn-games/strip-poker/types";
import {
  useIsRoleplay,
  useSaveStripPokerAge,
  useStripPokerMoment,
  useStartStripPoker,
  useStripPokerSeats,
  type StartStripPokerBody,
  type StripPokerSeat,
} from "../../hooks/use-strip-poker";
import { useStripPokerGameStore } from "../../stores/strip-poker-game.store";
import { PlayerChecklist, TurnGameSetup, useTurnGameSetup, type TurnGameSetupProps } from "./TurnGameSetup";

// 8 seats total (you + up to this many bots).
const MAX_BOTS = 7;
const MODES: Array<{ mode: ChipMode; label: string; hint: string }> = [
  { mode: "normal", label: "Normal", hint: "Poker's stack. Clothing covers bets once chips run short." },
  { mode: "short", label: "Short stack", hint: "Fewer chips, so clothing comes into play sooner." },
  { mode: "none", label: "No chips", hint: "Everyone antes an item each hand, and bets are counted in items. Whoever doesn't win loses what they put in." },
];
const DRAWS: Array<{ value: DrawWhen; label: string }> = [
  { value: "every_hand", label: "Every hand" },
  { value: "clothes_off", label: "When clothes come off" },
  { value: "game_end", label: "At the end of the game" },
  { value: "manual", label: "Only when I ask" },
];
const REACTS: Array<{ value: ReactWho; label: string }> = [
  { value: "everyone", label: "Anyone at the table" },
  { value: "winners_losers", label: "Winner and loser only" },
];
const TALKS: Array<{ value: TableTalk; label: string }> = [
  { value: "natural", label: "At the big moments" },
  { value: "chatty", label: "Often" },
  { value: "quiet", label: "Only after the hand" },
];
const SELECT =
  "w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-2 py-1.5 text-sm text-[var(--foreground)]";
const FIELD =
  "mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-sm text-[var(--foreground)]";

const wholeNumber = (value: string, min: number, fallback: number) =>
  Math.max(min, Math.floor(Number(value)) || fallback);

function NumberField({
  label,
  hint,
  value,
  min,
  fallback = min,
  onChange,
}: {
  label: string;
  hint?: string;
  value: number;
  min: number;
  fallback?: number;
  onChange: (value: number) => void;
}) {
  // Raw text while typing, so a number can be cleared and retyped.
  const [text, setText] = useState<string | null>(null);
  return (
    <label className="text-sm text-[var(--foreground)]">
      {label}
      <input
        type="number"
        min={min}
        value={text ?? value}
        onChange={(e) => {
          setText(e.target.value);
          onChange(wholeNumber(e.target.value, min, fallback));
        }}
        onBlur={() => setText(null)}
        className={FIELD}
      />
      {hint && <span className="mt-0.5 block text-xs text-[var(--muted-foreground)]">{hint}</span>}
    </label>
  );
}

/** Marks a player the pictures keep under the blanket, with a box to save their card's age. */
function BlanketAge({ chatId, seat }: { chatId: string; seat: StripPokerSeat }) {
  const save = useSaveStripPokerAge(chatId);
  const [age, setAge] = useState("");
  const value = Math.floor(Number(age));
  const valid = Number.isInteger(value) && value >= 18 && value <= 120;
  return (
    <div className="mb-1 flex flex-wrap items-center gap-1 text-xs text-[var(--muted-foreground)]">
      <span className="rounded bg-[var(--muted)] px-1.5 py-0.5 font-medium text-[var(--foreground)]">Blanket</span>
      <span>No age on the card, so pictures keep them covered.</span>
      <input
        type="number"
        min={18}
        max={120}
        placeholder="Age"
        value={age}
        onChange={(e) => setAge(e.target.value)}
        aria-label={`${seat.name}'s age`}
        className="w-16 rounded border border-[var(--border)] bg-[var(--background)] px-1 py-0.5 text-[var(--foreground)]"
      />
      <button
        type="button"
        disabled={!valid || save.isPending}
        onClick={() => save.mutate({ seatId: seat.seatId, age: value })}
        className="rounded border border-[var(--border)] px-2 py-0.5 text-[var(--foreground)] hover:bg-[var(--muted)] disabled:opacity-50"
      >
        {save.isPending ? "Saving…" : "Save to card"}
      </button>
      {save.isError && <span className="text-[var(--destructive)]">Could not save.</span>}
    </div>
  );
}

function ClothingList({
  chatId,
  seat,
  items,
  onChange,
}: {
  chatId: string;
  seat: StripPokerSeat;
  items: string[];
  onChange: (items: string[]) => void;
}) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const added = draft
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    if (added.length) onChange([...items, ...added].slice(0, MAX_CLOTHING_ITEMS));
    setDraft("");
  };
  return (
    <div className="rounded-lg border border-[var(--border)] p-2">
      <div className="mb-1 flex items-baseline gap-2 text-sm font-medium text-[var(--foreground)]">
        <span className="truncate">
          {seat.name}
        </span>
        <span className="ml-auto truncate text-xs font-normal text-[var(--muted-foreground)]">
          {seat.outfit ?? "No active outfit"}
        </span>
      </div>
      {seat.blanket && <BlanketAge chatId={chatId} seat={seat} />}
      <ol className="space-y-1">
        {items.map((item, i) => (
          <li key={i} className="flex items-center gap-1">
            <input
              value={item}
              maxLength={MAX_CLOTHING_ITEM_CHARS}
              aria-label={`${seat.name}, item ${i + 1}`}
              onChange={(e) => onChange(items.map((old, j) => (j === i ? e.target.value : old)))}
              className="min-w-0 flex-1 rounded border border-[var(--border)] bg-[var(--background)] px-2 py-0.5 text-sm text-[var(--foreground)]"
            />
            <button
              type="button"
              onClick={() => onChange(items.filter((_, j) => j !== i))}
              aria-label={`Remove ${item || `item ${i + 1}`}`}
              className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--muted)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
      </ol>
      <div className="mt-1 flex gap-1">
        <input
          value={draft}
          placeholder={items.length ? "Add an item" : "Add items, separated by commas"}
          aria-label={`Add clothing for ${seat.name}`}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            add();
          }}
          onBlur={add}
          className="min-w-0 flex-1 rounded border border-dashed border-[var(--border)] bg-[var(--background)] px-2 py-0.5 text-sm text-[var(--foreground)]"
        />
        <button
          type="button"
          onClick={add}
          className="rounded border border-[var(--border)] px-2 text-xs text-[var(--foreground)] hover:bg-[var(--muted)]"
        >
          Add
        </button>
      </div>
    </div>
  );
}

export function StripPokerSetup({ chatId, open, onClose }: TurnGameSetupProps) {
  const start = useStartStripPoker(chatId);
  const moment = useStripPokerMoment(chatId);
  const activeGame = useStripPokerGameStore((s) => (s.current?.chatId === chatId ? s.current : null));
  const { charIds, nameById } = useTurnGameSetup({ chatId, open, onClose }, activeGame);
  const { data, isError, refetch } = useStripPokerSeats(chatId, open);

  const seats = data?.seats ?? [];
  const bySeat = new Map(seats.map((seat) => [seat.seatId, seat]));
  const eligible = charIds.filter((id) => bySeat.get(id)?.minor !== true);
  const human = seats.find((seat) => seat.human);

  const [selected, setSelected] = useState<Set<string> | null>(null);
  const roleplay = useIsRoleplay(chatId);
  const [dealerCharacterId, setDealerCharacterId] = useState<string | null>(null);
  const [chipMode, setChipMode] = useState<ChipMode>("normal");
  const [drawWhen, setDrawWhen] = useState<DrawWhen>(DEFAULT_POKER_CONFIG.drawWhen);
  const [reactWho, setReactWho] = useState<ReactWho>(DEFAULT_POKER_CONFIG.reactWho);
  const [tableTalk, setTableTalk] = useState<TableTalk>(DEFAULT_POKER_CONFIG.tableTalk);
  const [startingStack, setStartingStack] = useState(DEFAULT_POKER_CONFIG.startingStack);
  const [shortStackBigBlinds, setShortStackBigBlinds] = useState(DEFAULT_POKER_CONFIG.shortStackBigBlinds);
  const [smallBlind, setSmallBlind] = useState(DEFAULT_POKER_CONFIG.smallBlind);
  const [itemValue, setItemValue] = useState<number | null>(null);
  const [blindIncreaseEveryHands, setBlindIncreaseEveryHands] = useState(DEFAULT_POKER_CONFIG.blindIncreaseEveryHands);
  const [handLimit, setHandLimit] = useState(DEFAULT_POKER_CONFIG.handLimit);
  /** Lists changed here, by seat; the others are as the Wardrobe has them. */
  const [edited, setEdited] = useState<Record<string, string[]>>({});

  const selectedIds = selected ?? new Set(eligible.slice(0, MAX_BOTS));
  const toggleSelected = (id: string) =>
    setSelected((current) => {
      const next = new Set(current ?? eligible.slice(0, MAX_BOTS));
      if (next.has(id)) next.delete(id);
      else if (next.size < MAX_BOTS) next.add(id);
      return next;
    });

  const bots = eligible.filter((id) => selectedIds.has(id));
  const playing = [human, ...bots.map((id) => bySeat.get(id))].filter((seat) => seat !== undefined);
  const itemsOf = (seat: StripPokerSeat) => edited[seat.seatId] ?? seat.items;
  const bigBlind = smallBlind * 2;
  const undressed = playing.filter((seat) => !itemsOf(seat).some((item) => item.trim()));

  const problem = isError
    ? "The players' clothes could not be loaded."
    : human?.minor
      ? "Your persona's card gives an age under 18."
      : chipMode === "none" && undressed.length > 0
        ? `Without chips everyone needs clothing: ${undressed.map((seat) => seat.name).join(", ")}.`
        : null;

  return (
    <TurnGameSetup
      open={open}
      onClose={onClose}
      title="Start Strip Poker"
      icon={Spade}
      start={{
        isPending: start.isPending,
        mutate: (body: StartStripPokerBody, options: { onSuccess: () => void }) =>
          start.mutate(body, {
            onSuccess: () => {
              void moment("start");
              options.onSuccess();
            },
          }),
      }}
      body={
        data && bots.length >= 1 && !problem
          ? {
              gameType: "strip-poker",
              config: {
                chipMode,
                startingStack,
                shortStackBigBlinds,
                smallBlind,
                itemValue: itemValue ?? bigBlind * DEFAULT_ITEM_BIG_BLINDS,
                blindIncreaseEveryHands,
                handLimit,
                dealerCharacterId,
                drawWhen,
                reactWho,
                tableTalk,
                clothing: Object.fromEntries(playing.map((seat) => [seat.seatId, itemsOf(seat)])),
                // The cards' own names: the Engine says "You" for a persona taken from the character library.
                seatNames: Object.fromEntries(playing.map((seat) => [seat.seatId, seat.name])),
                // Not crypto.randomUUID: the page may be open over plain http from another device.
                gameId: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`,
              },
              botCharacterIds: bots,
              humanFirst: true,
            }
          : null
      }
      label={`Deal (${bots.length + 1}p)`}
      pendingLabel="Dealing…"
    >
      {/* Players */}
      <section>
        <h3 className="mb-2 text-sm font-semibold text-[var(--foreground)]">Players</h3>
        {eligible.length === 0 ? (
          <p className="text-sm text-[var(--muted-foreground)]">Add at least one adult character to this chat to play.</p>
        ) : (
          <PlayerChecklist
            ids={eligible}
            nameById={nameById}
            selected={selectedIds}
            max={MAX_BOTS}
            onToggle={toggleSelected}
          />
        )}
        <p className="mt-1 text-xs text-[var(--muted-foreground)]">8 seats max (you + up to {MAX_BOTS} characters).</p>
      </section>

      {/* Mode */}
      <section>
        <h3 className="mb-2 text-sm font-semibold text-[var(--foreground)]">Stakes</h3>
        <div className="mb-2 flex gap-1" role="radiogroup" aria-label="Stakes">
          {MODES.map(({ mode, label }) => (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={chipMode === mode}
              onClick={() => setChipMode(mode)}
              className={`flex-1 rounded-lg border border-[var(--border)] px-2 py-1 text-sm ${
                chipMode === mode
                  ? "bg-[var(--primary)] font-semibold text-[var(--primary-foreground)]"
                  : "text-[var(--foreground)] hover:bg-[var(--muted)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="mb-2 text-xs text-[var(--muted-foreground)]">{MODES.find((m) => m.mode === chipMode)?.hint}</p>
        <div className="grid grid-cols-2 gap-3">
          {chipMode === "normal" && (
            <NumberField
              label="Starting stack"
              value={startingStack}
              min={100}
              fallback={DEFAULT_POKER_CONFIG.startingStack}
              onChange={setStartingStack}
            />
          )}
          {chipMode === "short" && (
            <NumberField
              label="Stack in big blinds"
              hint={`${shortStackBigBlinds * bigBlind} chips.`}
              value={shortStackBigBlinds}
              min={2}
              onChange={setShortStackBigBlinds}
            />
          )}
          {chipMode !== "none" && (
            <>
              <NumberField
                label="Small blind"
                hint={`Big blind is double (${bigBlind}).`}
                value={smallBlind}
                min={1}
                onChange={setSmallBlind}
              />
              <NumberField
                label="Each item is worth"
                hint={itemValue === null ? `${DEFAULT_ITEM_BIG_BLINDS} big blinds.` : "Chips."}
                value={itemValue ?? bigBlind * DEFAULT_ITEM_BIG_BLINDS}
                min={1}
                onChange={setItemValue}
              />
              <NumberField
                label="Blinds double every"
                hint="Hands (0 = never)."
                value={blindIncreaseEveryHands}
                min={0}
                onChange={setBlindIncreaseEveryHands}
              />
            </>
          )}
          <NumberField
            label="Hand limit"
            hint="0 = play until one player has anything left."
            value={handLimit}
            min={0}
            onChange={setHandLimit}
          />
        </div>
      </section>

      {/* Clothing */}
      <section>
        <h3 className="mb-1 text-sm font-semibold text-[var(--foreground)]">Clothing</h3>
        <p className="mb-2 text-xs text-[var(--muted-foreground)]">
          From each player's active outfit. The top item is put up first. Changes stay in this game.
        </p>
        {!data && !isError && <p className="text-sm text-[var(--muted-foreground)]">Reading outfits…</p>}
        <div className="space-y-2">
          {playing.map((seat) => (
            <ClothingList
              key={seat.seatId}
              chatId={chatId}
              seat={seat}
              items={itemsOf(seat)}
              onChange={(items) => setEdited((current) => ({ ...current, [seat.seatId]: items }))}
            />
          ))}
        </div>
      </section>

      {/* Pictures and reactions */}
      <section className="grid grid-cols-2 gap-3">
        <label className="text-sm text-[var(--foreground)]">
          Pictures
          <select value={drawWhen} onChange={(e) => setDrawWhen(e.target.value as DrawWhen)} className={`mt-1 ${SELECT}`}>
            {DRAWS.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <span className="mt-0.5 block text-xs text-[var(--muted-foreground)]">The board's Illustrate button works any time.</span>
        </label>
        <label className="text-sm text-[var(--foreground)]">
          Reactions
          <select value={reactWho} onChange={(e) => setReactWho(e.target.value as ReactWho)} className={`mt-1 ${SELECT}`}>
            {REACTS.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <span className="mt-0.5 block text-xs text-[var(--muted-foreground)]">After a hand. Whoever has nothing to say stays quiet.</span>
        </label>
        <label className="text-sm text-[var(--foreground)]">
          Table talk
          <select value={tableTalk} onChange={(e) => setTableTalk(e.target.value as TableTalk)} className={`mt-1 ${SELECT}`}>
            {TALKS.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </section>

      {/* Dealer */}
      <section>
        <h3 className="mb-2 text-sm font-semibold text-[var(--foreground)]">Dealer</h3>
        <select
          value={dealerCharacterId ?? ""}
          onChange={(e) => setDealerCharacterId(e.target.value || null)}
          className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-2 py-1.5 text-sm text-[var(--foreground)]"
        >
          <option value="">House dealer (silent)</option>
          {eligible.map((id) => (
            <option key={id} value={id}>
              {nameById.get(id) ?? id}
            </option>
          ))}
        </select>
        <p className="mt-1 text-xs text-[var(--muted-foreground)]">
          A character dealer joins the table talk, seated or not
          {roleplay ? "" : ", and each hand's outcome is posted under their name"}. The cards are dealt fairly either way.
        </p>
      </section>

      {problem && (
        <p className="text-sm text-[var(--destructive)]" role="alert">
          {problem}{" "}
          {isError && (
            <button type="button" onClick={() => void refetch()} className="underline">
              Try again
            </button>
          )}
        </p>
      )}
    </TurnGameSetup>
  );
}
