// eslint-disable-next-line local/no-module-state -- silences nothing
export const LIMIT = 3;
export const NAME = `gamma-${String(LIMIT)}`;
export const double = (value: number): number => value * 2;
export const KIND = Symbol.for('gamma');
export const SIZES = Object.freeze([1, 2]);
export const WORD = Object.freeze(/x/u);
export const byKey: ReadonlyMap<string, number> = new Map();
