import {
  calcPercentage,
  calculateWeightedAverageCost,
  fromPaise,
  toPaise,
} from './money.util';

describe('Money & WAC Costing Utilities', () => {
  it('converts rupees to paise and back deterministically without float drift', () => {
    expect(toPaise(19.99)).toBe(1999);
    expect(toPaise('600.00')).toBe(60000);
    expect(fromPaise(1999)).toBe(19.99);
  });

  it('computes Weighted Average Cost matching ShopGen AI Blueprint example', () => {
    // Opening stock: 10 shirts @ Rs 400, New purchase: 10 shirts @ Rs 500 => Avg cost = Rs 450
    const avg = calculateWeightedAverageCost(10, 400, 10, 500);
    expect(avg).toBe(450);
  });

  it('calculates gross margin percentage accurately', () => {
    expect(calcPercentage(toPaise(4000), toPaise(10000))).toBe(40);
    expect(calcPercentage(0, 0)).toBe(0);
  });
});
