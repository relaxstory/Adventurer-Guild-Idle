/** 依已完成的擴建次數取得對應數值；超出範圍時取最後一級。 */
export const tierValue = (values: readonly number[], count: number): number =>
  values[Math.min(count, values.length - 1)] ?? 0;
