import { D, type Decimal, type Numericish, toCost, toLedger, toQty } from "@/lib/money";

/**
 * Perpetual weighted-average costing (PLAN.md §5).
 *
 * State is the item's company-wide quantity and value. Inbound stock re-averages
 * the cost; outbound stock leaves at the current average, so the average itself
 * never moves on a sale.
 */
export interface CostState {
  quantity: Decimal;
  value: Decimal;
  avgCost: Decimal;
}

export function costState(quantity: Numericish, avgCost: Numericish): CostState {
  const q = D(quantity);
  const a = D(avgCost);
  return { quantity: q, value: toLedger(q.times(a)), avgCost: a };
}

/** `exactValue` (reversals only) brings back precisely what left, so the ledger reversal and stock agree. */
export function applyInbound(state: CostState, qty: Numericish, unitCost: Numericish, exactValue?: Numericish): CostState & { movementValue: Decimal } {
  const q = toQty(qty);
  const movementValue = exactValue === undefined ? toLedger(q.times(D(unitCost))) : toLedger(D(exactValue));
  const quantity = state.quantity.plus(q);
  if (!state.quantity.greaterThan(0)) {
    // Nothing on hand: the new average is simply this receipt's cost.
    const avgCost = toCost(D(unitCost));
    return { quantity, value: toLedger(quantity.times(avgCost)), avgCost, movementValue };
  }
  const value = toLedger(state.value.plus(movementValue));
  return { quantity, value, avgCost: toCost(value.dividedBy(quantity)), movementValue };
}

/**
 * `exactValue` (reversals only) takes out precisely the value a receipt brought
 * in and re-averages what is left, so voiding a purchase restores the average
 * it would have had without it. Falls back to the average when that would leave
 * negative value or strand value on zero quantity.
 */
export function applyOutbound(state: CostState, qty: Numericish, exactValue?: Numericish): CostState & { movementValue: Decimal; unitCost: Decimal } {
  const q = toQty(qty);
  if (exactValue !== undefined) {
    const quantity = state.quantity.minus(q);
    const out = toLedger(D(exactValue));
    const left = toLedger(state.value.minus(out));
    if (quantity.greaterThan(0) && !left.isNegative()) {
      return { quantity, value: left, avgCost: toCost(left.dividedBy(quantity)), movementValue: out, unitCost: q.isZero() ? state.avgCost : toCost(out.dividedBy(q)) };
    }
  }
  const unitCost = state.avgCost;
  const quantity = state.quantity.minus(q);
  // The last unit out takes whatever value is left, so rounding never strands value.
  const movementValue = quantity.isZero() ? state.value : toLedger(q.times(unitCost));
  return { quantity, value: toLedger(state.value.minus(movementValue)), avgCost: state.avgCost, movementValue, unitCost };
}

/**
 * Revalue an item to a new average cost without moving quantity. The movement
 * value is the change in the item's total value (positive = written up).
 */
export function applyRevaluation(state: CostState, newAvgCost: Numericish): CostState & { movementValue: Decimal } {
  const avgCost = toCost(D(newAvgCost));
  const value = toLedger(state.quantity.times(avgCost));
  return { quantity: state.quantity, value, avgCost, movementValue: toLedger(value.minus(state.value)) };
}
