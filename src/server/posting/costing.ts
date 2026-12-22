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

export function applyInbound(state: CostState, qty: Numericish, unitCost: Numericish): CostState & { movementValue: Decimal } {
  const q = toQty(qty);
  const movementValue = toLedger(q.times(D(unitCost)));
  const quantity = state.quantity.plus(q);
  if (!state.quantity.greaterThan(0)) {
    // Nothing on hand: the new average is simply this receipt's cost.
    const avgCost = toCost(D(unitCost));
    return { quantity, value: toLedger(quantity.times(avgCost)), avgCost, movementValue };
  }
  const value = toLedger(state.value.plus(movementValue));
  return { quantity, value, avgCost: toCost(value.dividedBy(quantity)), movementValue };
}

export function applyOutbound(state: CostState, qty: Numericish): CostState & { movementValue: Decimal; unitCost: Decimal } {
  const q = toQty(qty);
  const unitCost = state.avgCost;
  const quantity = state.quantity.minus(q);
  // The last unit out takes whatever value is left, so rounding never strands value.
  const movementValue = quantity.isZero() ? state.value : toLedger(q.times(unitCost));
  return { quantity, value: toLedger(state.value.minus(movementValue)), avgCost: state.avgCost, movementValue, unitCost };
}
