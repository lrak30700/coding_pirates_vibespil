import { describe, expect, it } from "vitest";
import {
  CASINO_MODES,
  comparePokerHands,
  createShuffledDeck,
  evaluatePokerHand,
  getPokerDealerHolds,
  getBlackjackPayout,
  getBlackjackValue,
  getDicePayout,
  getHorsePayout,
  getRoulettePayout,
  getSlotsPayout,
} from "../src/social-casino.ts";

const card = (rank, suit = "♠") => ({ rank, suit });

describe("Lucky Orbit practice tables", () => {
  it("offers the requested casino games plus slots and dice", () => {
    expect(CASINO_MODES.map(({ id }) => id)).toEqual([
      "roulette",
      "blackjack",
      "poker",
      "derby",
      "slots",
      "dice",
    ]);
  });

  it("handles blackjack aces, naturals, pushes, and busts", () => {
    expect(getBlackjackValue([card(1), card(9, "♥"), card(1, "♦")])).toBe(21);
    expect(getBlackjackValue([card(1), card(13, "♥")])).toBe(21);
    expect(getBlackjackPayout(21, 20, 10, true)).toBe(25);
    expect(getBlackjackPayout(21, 21, 10, true, true)).toBe(10);
    expect(getBlackjackPayout(22, 18, 10)).toBe(0);
  });

  it("ranks five-card poker hands and compares kicker strength", () => {
    const straightFlush = [card(1), card(2), card(3), card(4), card(5)].map((item) => ({
      ...item,
      suit: "♠",
    }));
    const fourOfAKind = [card(9, "♠"), card(9, "♥"), card(9, "♦"), card(9, "♣"), card(2)];
    expect(evaluatePokerHand(straightFlush).label).toBe("Straight flush");
    expect(comparePokerHands(straightFlush, fourOfAKind)).toBeGreaterThan(0);
    expect(
      comparePokerHands(
        [card(10), card(10, "♥"), card(14, "♦"), card(8, "♣"), card(4)],
        [card(10, "♣"), card(10, "♦"), card(13), card(8, "♥"), card(4, "♦")],
      ),
    ).toBeGreaterThan(0);
  });

  it("plays stronger five-card draw decisions for pairs and promising draws", () => {
    expect(getPokerDealerHolds([card(8), card(8, "♥"), card(3), card(6), card(11)])).toEqual([
      0, 1,
    ]);
    expect(
      getPokerDealerHolds([card(2, "♥"), card(5, "♥"), card(8, "♥"), card(12, "♥"), card(13, "♣")]),
    ).toEqual([0, 1, 2, 3]);
    expect(
      getPokerDealerHolds([card(2), card(3, "♥"), card(4, "♦"), card(5, "♣"), card(12)]),
    ).toEqual([0, 1, 2, 3]);
    expect(
      getPokerDealerHolds([card(1), card(3, "♥"), card(6, "♦"), card(9, "♣"), card(12)]),
    ).toEqual([0]);
  });

  it("settles roulette, slots, horse odds, and dice using practice-chip payouts", () => {
    expect(getRoulettePayout({ kind: "red" }, 1, 5)).toBe(10);
    expect(getRoulettePayout({ kind: "red" }, 0, 5)).toBe(0);
    expect(getRoulettePayout({ kind: "number", number: 17 }, 17, 3)).toBe(108);
    expect(getSlotsPayout(["7️⃣", "7️⃣", "7️⃣"], 2)).toBe(30);
    expect(getSlotsPayout(["⭐", "⭐", "🌙"], 5)).toBe(10);
    expect(getHorsePayout(3, 3, 5)).toBe(40);
    expect(getDicePayout("high", 7, 5)).toBe(5);
    expect(getDicePayout("low", 9, 5)).toBe(0);
  });

  it("creates a complete unique deck", () => {
    const deck = createShuffledDeck(() => 0);
    expect(deck).toHaveLength(52);
    expect(new Set(deck.map(({ rank, suit }) => `${rank}${suit}`)).size).toBe(52);
  });
});
