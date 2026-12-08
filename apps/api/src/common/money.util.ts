/**
 * Deterministic INR financial arithmetic helpers using integer paise
 * to avoid floating-point rounding errors.
 */
export function toPaise(amount: number | string | { toString(): string }): number {
  const num = typeof amount === 'number' ? amount : Number(amount.toString());
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

export function fromPaise(paise: number): number {
  return Number((paise / 100).toFixed(2));
}

export function formatRupeesString(paise: number): string {
  return (paise / 100).toFixed(2);
}

export function calcPercentage(partPaise: number, totalPaise: number): number {
  if (totalPaise <= 0) return 0;
  return Number(((partPaise / totalPaise) * 100).toFixed(2));
}

/**
 * Weighted Average Cost (WAC) formula:
 * newAvgCost = (existingQty * existingAvgCost + incomingQty * incomingUnitCost) / (existingQty + incomingQty)
 */
export function calculateWeightedAverageCost(
  existingQty: number,
  existingAvgCost: number,
  incomingQty: number,
  incomingUnitCost: number,
): number {
  const totalQty = existingQty + incomingQty;
  if (totalQty <= 0) return fromPaise(toPaise(incomingUnitCost));
  const existingTotalPaise = Math.max(0, existingQty) * toPaise(existingAvgCost);
  const incomingTotalPaise = incomingQty * toPaise(incomingUnitCost);
  const newAvgPaise = Math.round((existingTotalPaise + incomingTotalPaise) / totalQty);
  return fromPaise(newAvgPaise);
}
