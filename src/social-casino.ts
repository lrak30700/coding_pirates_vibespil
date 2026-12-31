import { CasinoStage } from "./casino-3d";

export type CasinoMode = "roulette" | "blackjack" | "poker" | "derby" | "slots" | "dice";

export const CASINO_MODES: { id: CasinoMode; label: string }[] = [
  { id: "roulette", label: "Roulette" },
  { id: "blackjack", label: "Blackjack" },
  { id: "poker", label: "5-Card Poker" },
  { id: "derby", label: "Horse Derby" },
  { id: "slots", label: "Slots" },
  { id: "dice", label: "Dice" },
];

export type PlayingCard = {
  rank: number;
  suit: "♠" | "♥" | "♦" | "♣";
};

export type RouletteWager =
  { kind: "red" | "black" | "odd" | "even" } | { kind: "number"; number: number };

export type PokerHandScore = {
  category: number;
  label: string;
  tiebreakers: number[];
};

const CHIP_SAVE_KEY = "starfall-arcade-lucky-orbit-chips";
const STARTING_CHIPS = 1000;
const RED_NUMBERS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const SUITS: PlayingCard["suit"][] = ["♠", "♥", "♦", "♣"];
const HORSE_NAMES = ["Comet", "Moonshot", "Aurora", "Supernova"];
const HORSE_ODDS = [2, 3, 5, 8];
const SLOT_SYMBOLS = ["🍒", "🔷", "⭐", "🌙", "7️⃣"];
const POKER_LABELS = [
  "High card",
  "One pair",
  "Two pair",
  "Three of a kind",
  "Straight",
  "Flush",
  "Full house",
  "Four of a kind",
  "Straight flush",
];

export function createShuffledDeck(random: () => number = Math.random): PlayingCard[] {
  const deck = SUITS.flatMap((suit) =>
    Array.from({ length: 13 }, (_, index) => ({ rank: index + 1, suit })),
  );
  for (let index = deck.length - 1; index > 0; index -= 1) {
    const target = Math.min(index, Math.floor(random() * (index + 1)));
    [deck[index], deck[target]] = [deck[target]!, deck[index]!];
  }
  return deck;
}

export function getBlackjackValue(cards: PlayingCard[]): number {
  let total = 0;
  let aces = 0;
  for (const card of cards) {
    if (card.rank === 1) {
      total += 11;
      aces += 1;
    } else {
      total += Math.min(card.rank, 10);
    }
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces -= 1;
  }
  return total;
}

export function getBlackjackPayout(
  playerTotal: number,
  dealerTotal: number,
  stake: number,
  playerNatural = false,
  dealerNatural = false,
): number {
  if (!Number.isInteger(stake) || stake < 1) {
    throw new Error("Blackjack stake must be a positive whole number of practice chips.");
  }
  if (playerTotal > 21) return 0;
  if (playerNatural && dealerNatural) return stake;
  if (dealerNatural) return 0;
  if (playerNatural) return Math.floor(stake * 2.5);
  if (dealerTotal > 21 || playerTotal > dealerTotal) return stake * 2;
  if (playerTotal === dealerTotal) return stake;
  return 0;
}

export function evaluatePokerHand(cards: PlayingCard[]): PokerHandScore {
  if (cards.length !== 5) throw new Error("A poker hand must contain exactly five cards.");
  const ranks = cards.map(({ rank }) => (rank === 1 ? 14 : rank)).sort((a, b) => b - a);
  const counts = new Map<number, number>();
  for (const rank of ranks) counts.set(rank, (counts.get(rank) ?? 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const flush = cards.every((card) => card.suit === cards[0]!.suit);
  const uniqueRanks = [...new Set(ranks)].sort((a, b) => b - a);
  const wheel = uniqueRanks.join(",") === "14,5,4,3,2";
  const straight = uniqueRanks.length === 5 && (ranks[0]! - ranks[4]! === 4 || wheel);
  const straightHigh = wheel ? 5 : ranks[0]!;
  const [first, second] = groups;

  if (flush && straight)
    return { category: 8, label: POKER_LABELS[8]!, tiebreakers: [straightHigh] };
  if (first?.[1] === 4)
    return {
      category: 7,
      label: POKER_LABELS[7]!,
      tiebreakers: [first[0], ...groups.slice(1).map(([rank]) => rank)],
    };
  if (first?.[1] === 3 && second?.[1] === 2)
    return { category: 6, label: POKER_LABELS[6]!, tiebreakers: [first[0], second[0]] };
  if (flush) return { category: 5, label: POKER_LABELS[5]!, tiebreakers: ranks };
  if (straight) return { category: 4, label: POKER_LABELS[4]!, tiebreakers: [straightHigh] };
  if (first?.[1] === 3)
    return {
      category: 3,
      label: POKER_LABELS[3]!,
      tiebreakers: [first[0], ...groups.slice(1).map(([rank]) => rank)],
    };
  if (first?.[1] === 2 && second?.[1] === 2)
    return {
      category: 2,
      label: POKER_LABELS[2]!,
      tiebreakers: [first[0], second[0], groups[2]![0]],
    };
  if (first?.[1] === 2)
    return {
      category: 1,
      label: POKER_LABELS[1]!,
      tiebreakers: [first[0], ...groups.slice(1).map(([rank]) => rank)],
    };
  return { category: 0, label: POKER_LABELS[0]!, tiebreakers: ranks };
}

export function getPokerDealerHolds(cards: PlayingCard[]): number[] {
  if (cards.length !== 5) throw new Error("A poker hand must contain exactly five cards.");
  const hand = evaluatePokerHand(cards);
  if (hand.category >= 4) return [0, 1, 2, 3, 4];

  const rankCounts = new Map<number, number>();
  cards.forEach(({ rank }) => rankCounts.set(rank, (rankCounts.get(rank) ?? 0) + 1));
  const pairsAndSets = [...rankCounts.entries()]
    .filter(([, count]) => count >= 2)
    .map(([rank]) => rank);
  if (pairsAndSets.length) {
    return cards.flatMap((card, index) => (pairsAndSets.includes(card.rank) ? [index] : []));
  }

  const suitCounts = new Map<PlayingCard["suit"], number>();
  cards.forEach(({ suit }) => suitCounts.set(suit, (suitCounts.get(suit) ?? 0) + 1));
  const flushSuit = [...suitCounts].find(([, count]) => count === 4)?.[0];
  if (flushSuit) return cards.flatMap((card, index) => (card.suit === flushSuit ? [index] : []));

  const highRanks = cards.map(({ rank }) => (rank === 1 ? 14 : rank));
  for (let high = 14; high >= 5; high -= 1) {
    const straightRanks =
      high === 5 ? [14, 2, 3, 4, 5] : [high - 4, high - 3, high - 2, high - 1, high];
    const matching = cards.flatMap((_, index) =>
      straightRanks.includes(highRanks[index]!) ? [index] : [],
    );
    if (matching.length === 4) return matching;
  }
  const highCard = cards.reduce(
    (best, card, index) =>
      (card.rank === 1 ? 14 : card.rank) > (cards[best]!.rank === 1 ? 14 : cards[best]!.rank)
        ? index
        : best,
    0,
  );
  return [highCard];
}

export function comparePokerHands(left: PlayingCard[], right: PlayingCard[]): number {
  const a = evaluatePokerHand(left);
  const b = evaluatePokerHand(right);
  const leftScore = [a.category, ...a.tiebreakers];
  const rightScore = [b.category, ...b.tiebreakers];
  for (let index = 0; index < Math.max(leftScore.length, rightScore.length); index += 1) {
    const difference = (leftScore[index] ?? 0) - (rightScore[index] ?? 0);
    if (difference !== 0) return Math.sign(difference);
  }
  return 0;
}

export function getRoulettePayout(wager: RouletteWager, result: number, stake: number): number {
  if (!Number.isInteger(result) || result < 0 || result > 36) {
    throw new Error("Roulette result must be between zero and 36.");
  }
  if (!Number.isInteger(stake) || stake < 1) {
    throw new Error("Roulette stake must be a positive whole number of practice chips.");
  }
  const won =
    wager.kind === "number"
      ? wager.number === result
      : wager.kind === "red"
        ? RED_NUMBERS.has(result)
        : wager.kind === "black"
          ? result !== 0 && !RED_NUMBERS.has(result)
          : wager.kind === "odd"
            ? result > 0 && result % 2 === 1
            : result > 0 && result % 2 === 0;
  if (!won) return 0;
  return wager.kind === "number" ? stake * 36 : stake * 2;
}

export function getSlotsPayout(symbols: string[], stake: number): number {
  if (symbols.length !== 3 || !Number.isInteger(stake) || stake < 1) {
    throw new Error("Slots require three symbols and a positive whole-number stake.");
  }
  if (symbols[0] === symbols[1] && symbols[1] === symbols[2]) {
    return stake * (symbols[0] === "7️⃣" ? 15 : 8);
  }
  if (new Set(symbols).size === 2) return stake * 2;
  return 0;
}

export function getHorsePayout(horseIndex: number, winnerIndex: number, stake: number): number {
  if (
    !Number.isInteger(horseIndex) ||
    horseIndex < 0 ||
    horseIndex >= HORSE_ODDS.length ||
    !Number.isInteger(winnerIndex) ||
    winnerIndex < 0 ||
    winnerIndex >= HORSE_ODDS.length ||
    !Number.isInteger(stake) ||
    stake < 1
  ) {
    throw new Error("Horse wagers need a valid runner and a positive whole-number stake.");
  }
  return horseIndex === winnerIndex ? stake * HORSE_ODDS[horseIndex]! : 0;
}

export function getDicePayout(guess: "high" | "low", total: number, stake: number): number {
  if (
    !Number.isInteger(total) ||
    total < 2 ||
    total > 12 ||
    !Number.isInteger(stake) ||
    stake < 1
  ) {
    throw new Error("Dice needs a total between two and 12 and a positive whole-number stake.");
  }
  if (total === 7) return stake;
  if ((guess === "high" && total >= 8) || (guess === "low" && total <= 6)) return stake * 2;
  return 0;
}

function casinoNode<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text = "",
): HTMLElementTagNameMap[K] {
  const result = document.createElement(tag);
  result.className = className;
  result.textContent = text;
  return result;
}

function formatRank(rank: number): string {
  return rank === 1
    ? "A"
    : rank === 11
      ? "J"
      : rank === 12
        ? "Q"
        : rank === 13
          ? "K"
          : String(rank);
}

function formatCard(card: PlayingCard): string {
  return `${formatRank(card.rank)}${card.suit}`;
}

function isRedSuit(card: PlayingCard): boolean {
  return card.suit === "♥" || card.suit === "♦";
}

function loadChips(): number {
  try {
    const value = Number(window.localStorage.getItem(CHIP_SAVE_KEY));
    return Number.isSafeInteger(value) && value >= 0 ? value : STARTING_CHIPS;
  } catch {
    return STARTING_CHIPS;
  }
}

function saveChips(value: number): void {
  try {
    window.localStorage.setItem(CHIP_SAVE_KEY, String(value));
  } catch {
    // Chips remain usable for the current visit when storage is unavailable.
  }
}

export class SocialCasinoGame {
  readonly element: HTMLElement;
  private readonly balanceLabel: HTMLElement;
  private readonly betInput: HTMLInputElement;
  private readonly refillButton: HTMLButtonElement;
  private readonly message: HTMLElement;
  private readonly gamePanel: HTMLElement;
  private readonly stageHost: HTMLElement;
  private stage: CasinoStage | null = null;
  private stageAction = 0;
  private readonly modeButtons = new Map<CasinoMode, HTMLButtonElement>();
  private mode: CasinoMode = "roulette";
  private balance = loadChips();
  private active = true;
  private rouletteKind: "red" | "black" | "odd" | "even" | "number" = "red";
  private rouletteNumber = 17;
  private lastRoulette: number | null = null;
  private blackjackDeck: PlayingCard[] = [];
  private blackjackPlayer: PlayingCard[] = [];
  private blackjackDealer: PlayingCard[] = [];
  private blackjackStake = 0;
  private blackjackActive = false;
  private pokerDeck: PlayingCard[] = [];
  private pokerPlayer: PlayingCard[] = [];
  private pokerDealer: PlayingCard[] = [];
  private pokerStake = 0;
  private pokerActive = false;
  private readonly pokerHeld = new Set<number>();
  private selectedHorse = 0;
  private horseWinner: number | null = null;
  private horseStake = 0;
  private raceInProgress = false;
  private raceFrame = 0;
  private raceLastFrame = 0;
  private readonly horseProgress = [0, 0, 0, 0];
  private readonly horseSpeeds = [0, 0, 0, 0];
  private horseProgressBars: HTMLElement[] = [];
  private diceGuess: "high" | "low" = "high";

  constructor(private readonly onBack: () => void) {
    this.element = casinoNode("section", "social-casino");
    const header = casinoNode("header", "casino-header");
    const heading = casinoNode("div", "casino-heading");
    heading.append(
      casinoNode("p", "hub-eyebrow", "STARFALL ARCADE · PRACTICE TABLES"),
      casinoNode("h2", "casino-title", "Lucky Orbit"),
    );
    const back = casinoNode("button", "arcade-button", "← GAME LIBRARY");
    back.type = "button";
    back.addEventListener("click", this.onBack);
    header.append(heading, back);

    const notice = casinoNode(
      "p",
      "casino-notice",
      "Practice chips only · no real money, purchases, or cash-out.",
    );
    notice.setAttribute("role", "note");
    const balancePanel = casinoNode("div", "casino-balance-panel");
    const balanceCopy = casinoNode("div", "casino-balance-copy");
    balanceCopy.append(casinoNode("span", "casino-label", "YOUR PRACTICE CHIPS"));
    this.balanceLabel = casinoNode("strong", "casino-balance", "");
    balanceCopy.append(this.balanceLabel);
    this.betInput = document.createElement("input");
    this.betInput.className = "casino-bet-input";
    this.betInput.type = "number";
    this.betInput.min = "1";
    this.betInput.step = "5";
    this.betInput.value = "25";
    this.betInput.setAttribute("aria-label", "Practice chip wager");
    const betLabel = casinoNode("label", "casino-label casino-bet-label", "WAGER");
    betLabel.append(this.betInput);
    this.refillButton = casinoNode("button", "casino-refill", "REFILL 1,000 FREE CHIPS");
    this.refillButton.type = "button";
    this.refillButton.addEventListener("click", () => this.refillChips());
    balancePanel.append(balanceCopy, betLabel, this.refillButton);

    const nav = casinoNode("nav", "casino-tabs");
    nav.setAttribute("aria-label", "Casino game selection");
    nav.setAttribute("role", "tablist");
    for (const game of CASINO_MODES) {
      const tab = casinoNode("button", "casino-tab", game.label);
      tab.type = "button";
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-pressed", String(game.id === this.mode));
      tab.addEventListener("click", () => {
        this.mode = game.id;
        this.renderGame();
      });
      this.modeButtons.set(game.id, tab);
      nav.append(tab);
    }

    this.stageHost = casinoNode("div", "game-3d-stage casino-3d-stage");
    this.stageHost.setAttribute("aria-hidden", "true");
    this.gamePanel = casinoNode("section", "casino-game-panel");
    this.gamePanel.setAttribute("role", "tabpanel");
    this.message = casinoNode(
      "p",
      "casino-message",
      "Choose a table and place a practice-chip wager.",
    );
    this.message.setAttribute("role", "status");
    this.message.setAttribute("aria-live", "polite");
    this.element.append(
      header,
      notice,
      balancePanel,
      nav,
      this.stageHost,
      this.gamePanel,
      this.message,
    );
    this.updateBalance();
    this.renderGame();
  }

  activate(): void {
    this.active = true;
    if (!this.stage) {
      try {
        this.stageHost.hidden = false;
        this.stage = new CasinoStage(this.stageHost);
        this.updateStage();
      } catch {
        this.stageHost.hidden = true;
      }
    }
    if (this.raceInProgress && !this.raceFrame)
      this.raceFrame = requestAnimationFrame(this.tickRace);
  }

  deactivate(): void {
    this.active = false;
    this.stage?.dispose();
    this.stage = null;
    if (this.raceFrame) cancelAnimationFrame(this.raceFrame);
    this.raceFrame = 0;
    if (this.raceInProgress && this.horseWinner !== null) this.finishRace(this.horseWinner);
    this.refundOpenHand();
  }

  private updateBalance(): void {
    this.balanceLabel.textContent = this.balance.toLocaleString("en");
    this.refillButton.disabled =
      this.balance > 0 || this.blackjackActive || this.pokerActive || this.raceInProgress;
    this.betInput.max = String(Math.max(1, this.balance));
  }

  private setMessage(text: string): void {
    this.message.textContent = text;
  }

  private readStake(): number | null {
    const stake = Number(this.betInput.value);
    if (!Number.isSafeInteger(stake) || stake < 1 || stake > this.balance) {
      this.setMessage(
        `Enter a whole-number wager from 1 to ${this.balance.toLocaleString()} practice chips.`,
      );
      return null;
    }
    return stake;
  }

  private debitStake(): number | null {
    const stake = this.readStake();
    if (stake === null) return null;
    this.balance -= stake;
    saveChips(this.balance);
    this.updateBalance();
    return stake;
  }

  private settlePayout(payout: number, stake: number, result: string): void {
    this.balance += payout;
    saveChips(this.balance);
    this.updateBalance();
    this.setMessage(
      payout > stake
        ? `${result} · +${(payout - stake).toLocaleString()} chips profit.`
        : payout === stake
          ? `${result} · wager returned.`
          : `${result} · wager lost.`,
    );
  }

  private refillChips(): void {
    if (this.balance > 0 || this.blackjackActive || this.pokerActive || this.raceInProgress) return;
    this.balance = STARTING_CHIPS;
    saveChips(this.balance);
    this.updateBalance();
    this.setMessage("1,000 free practice chips added. There is no purchase or cash-out.");
  }

  private makeButton(
    label: string,
    callback: () => void,
    className = "casino-action",
  ): HTMLButtonElement {
    const button = casinoNode("button", className, label);
    button.type = "button";
    button.addEventListener("click", callback);
    return button;
  }

  private addPanelHeading(title: string, description: string): void {
    const heading = casinoNode("div", "casino-panel-heading");
    heading.append(casinoNode("h3", "casino-panel-title", title));
    heading.append(casinoNode("p", "casino-panel-description", description));
    this.gamePanel.append(heading);
  }

  private updateStage(): void {
    const poker = this.mode === "poker";
    this.stage?.update({
      mode: this.mode,
      roulette: this.lastRoulette,
      player: poker ? this.pokerPlayer : this.blackjackPlayer,
      dealer: poker ? this.pokerDealer : this.blackjackDealer,
      hideDealer: poker ? this.pokerActive : this.blackjackActive,
      horses: this.horseProgress,
      slots: this.lastSlotResult,
      dice: this.lastDiceRoll,
      action: this.stageAction,
    });
  }

  private renderGame(): void {
    this.updateStage();
    this.gamePanel.replaceChildren();
    this.horseProgressBars = [];
    for (const [mode, button] of this.modeButtons) {
      button.setAttribute("aria-pressed", String(mode === this.mode));
    }
    switch (this.mode) {
      case "roulette":
        this.renderRoulette();
        break;
      case "blackjack":
        this.renderBlackjack();
        break;
      case "poker":
        this.renderPoker();
        break;
      case "derby":
        this.renderDerby();
        break;
      case "slots":
        this.renderSlots();
        break;
      case "dice":
        this.renderDice();
        break;
    }
  }

  private renderRoulette(): void {
    this.addPanelHeading(
      "European Roulette",
      "Pick one color, parity, or a single number. Zero is green and breaks red/black and odd/even bets.",
    );
    const controls = casinoNode("div", "casino-control-row");
    const wagerLabel = casinoNode("label", "casino-label", "BET ON");
    const wagerSelect = document.createElement("select");
    wagerSelect.className = "casino-select";
    wagerSelect.setAttribute("aria-label", "Roulette bet type");
    const options: [string, string][] = [
      ["red", "Red"],
      ["black", "Black"],
      ["odd", "Odd"],
      ["even", "Even"],
      ["number", "Single number · 35 to 1"],
    ];
    for (const [value, label] of options) {
      const option = casinoNode("option", "", label);
      option.value = value;
      wagerSelect.append(option);
    }
    wagerSelect.value = this.rouletteKind;
    const numberLabel = casinoNode("label", "casino-label", "NUMBER");
    const numberSelect = document.createElement("select");
    numberSelect.className = "casino-select casino-number-select";
    numberSelect.setAttribute("aria-label", "Roulette number");
    for (let number = 0; number <= 36; number += 1) {
      const option = casinoNode("option", "", String(number));
      option.value = String(number);
      numberSelect.append(option);
    }
    numberSelect.value = String(this.rouletteNumber);
    numberLabel.append(numberSelect);
    numberLabel.hidden = this.rouletteKind !== "number";
    wagerLabel.append(wagerSelect);
    wagerSelect.addEventListener("change", () => {
      this.rouletteKind = wagerSelect.value as typeof this.rouletteKind;
      numberLabel.hidden = this.rouletteKind !== "number";
    });
    numberSelect.addEventListener(
      "change",
      () => (this.rouletteNumber = Number(numberSelect.value)),
    );
    controls.append(
      wagerLabel,
      numberLabel,
      this.makeButton("SPIN THE WHEEL", () => this.spinRoulette()),
    );
    this.gamePanel.append(controls);
    if (this.lastRoulette !== null) {
      const red = RED_NUMBERS.has(this.lastRoulette);
      this.gamePanel.append(
        casinoNode(
          "div",
          `roulette-result ${this.lastRoulette === 0 ? "roulette-green" : red ? "roulette-red" : "roulette-black"}`,
          `${this.lastRoulette} · ${this.lastRoulette === 0 ? "ZERO" : red ? "RED" : "BLACK"}`,
        ),
      );
    }
  }

  private spinRoulette(): void {
    const stake = this.debitStake();
    if (stake === null) return;
    const result = Math.floor(Math.random() * 37);
    this.lastRoulette = result;
    this.stageAction++;
    const wager: RouletteWager =
      this.rouletteKind === "number"
        ? { kind: "number", number: this.rouletteNumber }
        : { kind: this.rouletteKind };
    const payout = getRoulettePayout(wager, result, stake);
    const color = result === 0 ? "green" : RED_NUMBERS.has(result) ? "red" : "black";
    this.settlePayout(
      payout,
      stake,
      `${result} ${color.toUpperCase()}${payout ? " — nice spin" : ""}`,
    );
    this.renderGame();
  }

  private renderBlackjack(): void {
    this.addPanelHeading(
      "Blackjack",
      "Beat the dealer without going over 21. A natural blackjack pays 3:2; ties return your wager.",
    );
    const table = casinoNode("div", "card-table");
    table.append(casinoNode("h4", "casino-hand-title", "DEALER"));
    table.append(this.renderHand(this.blackjackDealer, this.blackjackActive));
    if (this.blackjackDealer.length) {
      const value = this.blackjackActive
        ? getBlackjackValue(this.blackjackDealer.slice(0, 1))
        : getBlackjackValue(this.blackjackDealer);
      table.append(
        casinoNode(
          "p",
          "casino-hand-total",
          this.blackjackActive ? `SHOWING ${value}` : `TOTAL ${value}`,
        ),
      );
    }
    table.append(casinoNode("h4", "casino-hand-title", "YOU"));
    table.append(this.renderHand(this.blackjackPlayer));
    if (this.blackjackPlayer.length) {
      table.append(
        casinoNode("p", "casino-hand-total", `TOTAL ${getBlackjackValue(this.blackjackPlayer)}`),
      );
    }
    const controls = casinoNode("div", "casino-control-row");
    controls.append(
      this.makeButton(this.blackjackActive ? "HIT" : "DEAL HAND", () =>
        this.blackjackActive ? this.hitBlackjack() : this.dealBlackjack(),
      ),
    );
    if (this.blackjackActive) {
      controls.append(
        this.makeButton("STAND", () => this.standBlackjack(), "casino-action casino-secondary"),
      );
    }
    table.append(controls);
    this.gamePanel.append(table);
  }

  private dealBlackjack(): void {
    const stake = this.debitStake();
    if (stake === null) return;
    this.blackjackStake = stake;
    this.blackjackDeck = createShuffledDeck();
    this.blackjackPlayer = [this.blackjackDeck.pop()!, this.blackjackDeck.pop()!];
    this.blackjackDealer = [this.blackjackDeck.pop()!, this.blackjackDeck.pop()!];
    this.blackjackActive = true;
    const playerNatural = getBlackjackValue(this.blackjackPlayer) === 21;
    const dealerNatural = getBlackjackValue(this.blackjackDealer) === 21;
    if (playerNatural || dealerNatural) this.finishBlackjack();
    else this.setMessage("Cards dealt. Hit for another card or stand on your total.");
    this.renderGame();
  }

  private hitBlackjack(): void {
    if (!this.blackjackActive) return;
    this.blackjackPlayer.push(this.blackjackDeck.pop()!);
    if (getBlackjackValue(this.blackjackPlayer) > 21) this.finishBlackjack();
    else this.setMessage("Card drawn. Hit again or stand.");
    this.renderGame();
  }

  private standBlackjack(): void {
    if (!this.blackjackActive) return;
    while (getBlackjackValue(this.blackjackDealer) < 17) {
      this.blackjackDealer.push(this.blackjackDeck.pop()!);
    }
    this.finishBlackjack();
    this.renderGame();
  }

  private finishBlackjack(): void {
    const playerTotal = getBlackjackValue(this.blackjackPlayer);
    const dealerTotal = getBlackjackValue(this.blackjackDealer);
    const playerNatural = this.blackjackPlayer.length === 2 && playerTotal === 21;
    const dealerNatural = this.blackjackDealer.length === 2 && dealerTotal === 21;
    const payout = getBlackjackPayout(
      playerTotal,
      dealerTotal,
      this.blackjackStake,
      playerNatural,
      dealerNatural,
    );
    const outcome =
      playerTotal > 21
        ? "Bust"
        : dealerNatural && playerNatural
          ? "Push — both have blackjack"
          : playerNatural
            ? "Blackjack!"
            : dealerTotal > 21
              ? "Dealer busts"
              : playerTotal > dealerTotal
                ? "You win"
                : playerTotal === dealerTotal
                  ? "Push"
                  : "Dealer wins";
    this.blackjackActive = false;
    this.settlePayout(payout, this.blackjackStake, outcome);
    this.blackjackStake = 0;
    this.updateBalance();
  }

  private renderHand(
    cards: PlayingCard[],
    concealDealerCard = false,
    held: Set<number> | null = null,
    onHold?: (index: number) => void,
  ): HTMLElement {
    const hand = casinoNode("div", "casino-card-hand");
    cards.forEach((card, index) => {
      const concealed = concealDealerCard && index === 1;
      const cardNode = casinoNode(
        held ? "button" : "span",
        `playing-card ${concealed ? "playing-card-back" : isRedSuit(card) ? "playing-card-red" : "playing-card-black"}${held?.has(index) ? " playing-card-held" : ""}`,
        concealed ? "✦" : formatCard(card),
      );
      if (cardNode instanceof HTMLButtonElement) {
        cardNode.type = "button";
        cardNode.setAttribute(
          "aria-label",
          `${held?.has(index) ? "Release" : "Hold"} ${formatCard(card)}`,
        );
        cardNode.setAttribute("aria-pressed", String(held?.has(index)));
        cardNode.addEventListener("click", () => onHold?.(index));
      }
      hand.append(cardNode);
    });
    return hand;
  }

  private renderPoker(): void {
    this.addPanelHeading(
      "Five-Card Draw",
      "Choose up to three cards to hold, draw replacements, then compare hands with the house.",
    );
    const table = casinoNode("div", "card-table");
    table.append(casinoNode("h4", "casino-hand-title", "HOUSE"));
    table.append(this.renderHand(this.pokerDealer, this.pokerActive));
    table.append(casinoNode("h4", "casino-hand-title", "YOUR HAND · SELECT TO HOLD"));
    table.append(
      this.renderHand(this.pokerPlayer, false, this.pokerHeld, (index) => {
        if (!this.pokerActive) return;
        if (this.pokerHeld.has(index)) this.pokerHeld.delete(index);
        else if (this.pokerHeld.size < 3) this.pokerHeld.add(index);
        this.renderGame();
      }),
    );
    const controls = casinoNode("div", "casino-control-row");
    controls.append(
      this.makeButton(this.pokerActive ? "DRAW & REVEAL" : "DEAL POKER HAND", () =>
        this.pokerActive ? this.drawPoker() : this.dealPoker(),
      ),
    );
    table.append(controls);
    this.gamePanel.append(table);
  }

  private dealPoker(): void {
    const stake = this.debitStake();
    if (stake === null) return;
    this.pokerStake = stake;
    this.pokerDeck = createShuffledDeck();
    this.pokerPlayer = Array.from({ length: 5 }, () => this.pokerDeck.pop()!);
    this.pokerDealer = Array.from({ length: 5 }, () => this.pokerDeck.pop()!);
    this.pokerHeld.clear();
    this.pokerActive = true;
    this.setMessage("Choose up to three cards to hold, then draw.");
    this.renderGame();
  }

  private drawPoker(): void {
    if (!this.pokerActive) return;
    const playerFinal = this.pokerPlayer.map((card, index) =>
      this.pokerHeld.has(index) ? card : this.pokerDeck.pop()!,
    );
    const dealerHolds = new Set(getPokerDealerHolds(this.pokerDealer));
    const dealerFinal = this.pokerDealer.map((card, index) => {
      return dealerHolds.has(index) ? card : this.pokerDeck.pop()!;
    });
    const comparison = comparePokerHands(playerFinal, dealerFinal);
    const playerScore = evaluatePokerHand(playerFinal);
    const dealerScore = evaluatePokerHand(dealerFinal);
    const payout = comparison > 0 ? this.pokerStake * 2 : comparison === 0 ? this.pokerStake : 0;
    this.pokerPlayer = playerFinal;
    this.pokerDealer = dealerFinal;
    this.pokerActive = false;
    this.pokerHeld.clear();
    const outcome =
      comparison > 0
        ? `${playerScore.label} beats ${dealerScore.label}`
        : comparison === 0
          ? `Tie · both show ${playerScore.label}`
          : `${dealerScore.label} beats your ${playerScore.label}`;
    this.settlePayout(payout, this.pokerStake, outcome);
    this.pokerStake = 0;
    this.updateBalance();
    this.renderGame();
  }

  private renderDerby(): void {
    this.addPanelHeading(
      "Cosmic Horse Derby",
      "Choose a runner and its practice-chip odds. The winner is revealed by a short animated race.",
    );
    const runners = casinoNode("div", "horse-list");
    HORSE_NAMES.forEach((name, index) => {
      const choice = this.makeButton(
        `${name} · ${HORSE_ODDS[index]}×`,
        () => {
          if (this.raceInProgress) return;
          this.selectedHorse = index;
          this.renderGame();
        },
        `horse-choice${index === this.selectedHorse ? " horse-choice-selected" : ""}`,
      );
      choice.setAttribute("aria-pressed", String(index === this.selectedHorse));
      const lane = casinoNode("div", "horse-lane");
      const horse = casinoNode("span", "horse-token", ["♞", "♘", "♞", "♘"][index]);
      const track = casinoNode("span", "horse-track");
      const progress = casinoNode("span", "horse-progress");
      progress.style.width = `${this.horseProgress[index]! * 100}%`;
      this.horseProgressBars[index] = progress;
      track.append(progress);
      lane.append(horse, track);
      const runner = casinoNode("div", "horse-runner");
      runner.append(choice, lane);
      runners.append(runner);
    });
    this.gamePanel.append(runners);
    this.gamePanel.append(
      this.makeButton(this.raceInProgress ? "RACE IN PROGRESS…" : "PLACE WAGER & RACE", () =>
        this.startRace(),
      ),
    );
    if (this.horseWinner !== null) {
      this.gamePanel.append(
        casinoNode(
          "p",
          "horse-result",
          `${HORSE_NAMES[this.horseWinner]} won · odds ${HORSE_ODDS[this.horseWinner]}×`,
        ),
      );
    }
  }

  private startRace(): void {
    if (this.raceInProgress) return;
    const stake = this.debitStake();
    if (stake === null) return;
    this.horseStake = stake;
    this.horseWinner = Math.floor(Math.random() * HORSE_NAMES.length);
    this.horseProgress.fill(0);
    this.horseSpeeds.forEach((_, index) => {
      this.horseSpeeds[index] = 0.2 + Math.random() * 0.13 + (index === this.horseWinner ? 0.3 : 0);
    });
    this.raceInProgress = true;
    this.stageAction++;
    this.raceLastFrame = 0;
    this.setMessage("The gates are open! Watch the runners charge for the finish.");
    this.renderGame();
    this.raceFrame = requestAnimationFrame(this.tickRace);
  }

  private readonly tickRace = (time: number): void => {
    this.raceFrame = 0;
    if (!this.active || !this.raceInProgress) return;
    const dt = this.raceLastFrame === 0 ? 0 : Math.min((time - this.raceLastFrame) / 1000, 0.05);
    this.raceLastFrame = time;
    let finished = false;
    for (let index = 0; index < this.horseProgress.length; index += 1) {
      this.horseProgress[index] = Math.min(
        1,
        this.horseProgress[index]! + this.horseSpeeds[index]! * dt,
      );
      this.horseProgressBars[index]?.style.setProperty(
        "width",
        `${this.horseProgress[index]! * 100}%`,
      );
      finished ||= this.horseProgress[index] === 1;
    }
    if (finished && this.horseWinner !== null) {
      this.finishRace(this.horseWinner);
      return;
    }
    this.raceFrame = requestAnimationFrame(this.tickRace);
  };

  private finishRace(winner: number): void {
    if (!this.raceInProgress) return;
    this.raceInProgress = false;
    this.raceFrame = 0;
    this.horseProgress[winner] = 1;
    const payout = getHorsePayout(this.selectedHorse, winner, this.horseStake);
    this.settlePayout(
      payout,
      this.horseStake,
      `${HORSE_NAMES[winner]} wins the derby${winner === this.selectedHorse ? " — your pick took the cup" : ""}`,
    );
    this.horseStake = 0;
    this.renderGame();
  }

  private renderSlots(): void {
    this.addPanelHeading(
      "Starlight Slots",
      "Match two symbols for a small return or hit three for the jackpot.",
    );
    const reels = casinoNode("div", "slot-reels");
    const roll = this.lastSlotResult ?? ["✦", "✦", "✦"];
    for (const symbol of roll) reels.append(casinoNode("span", "slot-reel", symbol));
    this.gamePanel.append(
      reels,
      this.makeButton("SPIN · JACKPOT PAYS 15×", () => this.spinSlots()),
    );
  }

  private lastSlotResult: string[] | null = null;

  private spinSlots(): void {
    const stake = this.debitStake();
    if (stake === null) return;
    this.stageAction++;
    this.lastSlotResult = Array.from(
      { length: 3 },
      () => SLOT_SYMBOLS[Math.floor(Math.random() * SLOT_SYMBOLS.length)]!,
    );
    const payout = getSlotsPayout(this.lastSlotResult, stake);
    this.settlePayout(payout, stake, `${this.lastSlotResult.join(" · ")}`);
    this.renderGame();
  }

  private renderDice(): void {
    this.addPanelHeading(
      "Double Dice",
      "Pick high (8–12) or low (2–6). A total of seven is a push and returns your wager.",
    );
    const controls = casinoNode("div", "casino-control-row");
    for (const guess of ["high", "low"] as const) {
      const button = this.makeButton(
        guess === "high" ? "HIGH · 8–12" : "LOW · 2–6",
        () => {
          this.diceGuess = guess;
          this.renderGame();
        },
        `casino-action ${this.diceGuess === guess ? "casino-selected" : "casino-secondary"}`,
      );
      button.setAttribute("aria-pressed", String(this.diceGuess === guess));
      controls.append(button);
    }
    controls.append(this.makeButton("ROLL THE DICE", () => this.rollDice()));
    this.gamePanel.append(controls);
    if (this.lastDiceRoll !== null) {
      this.gamePanel.append(
        casinoNode(
          "p",
          "dice-result",
          `Last roll: ${this.lastDiceRoll[0]} + ${this.lastDiceRoll[1]} = ${this.lastDiceRoll[0] + this.lastDiceRoll[1]}`,
        ),
      );
    }
  }

  private lastDiceRoll: [number, number] | null = null;

  private rollDice(): void {
    const stake = this.debitStake();
    if (stake === null) return;
    this.stageAction++;
    this.lastDiceRoll = [Math.floor(Math.random() * 6) + 1, Math.floor(Math.random() * 6) + 1];
    const total = this.lastDiceRoll[0] + this.lastDiceRoll[1];
    const payout = getDicePayout(this.diceGuess, total, stake);
    const result =
      total === 7
        ? `${total} — push`
        : `${total} — ${this.diceGuess.toUpperCase()} ${payout ? "wins" : "loses"}`;
    this.settlePayout(payout, stake, result);
    this.renderGame();
  }

  private refundOpenHand(): void {
    let refund = 0;
    if (this.blackjackActive) {
      refund += this.blackjackStake;
      this.blackjackActive = false;
      this.blackjackStake = 0;
    }
    if (this.pokerActive) {
      refund += this.pokerStake;
      this.pokerActive = false;
      this.pokerStake = 0;
      this.pokerHeld.clear();
    }
    if (refund > 0) {
      this.balance += refund;
      saveChips(this.balance);
      this.updateBalance();
      this.setMessage("Unfinished hand closed; its practice-chip wager was returned.");
    }
  }
}
