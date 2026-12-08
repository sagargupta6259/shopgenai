export function formatInr(amount: number | string | { toString(): string }): string {
  const num = typeof amount === 'number' ? amount : Number(amount?.toString() ?? 0);
  if (!Number.isFinite(num)) return '₹0';
  return `₹${num.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}
