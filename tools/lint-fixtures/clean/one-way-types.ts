const PREFIX = 'a';
const SUFFIX = 'b';

export const list: number[] = [];

export interface Shape {
  readonly size: number;
}

export type Lookup = Record<string, number>;

export const items: Map<string, number> = new Map();

export const parse = (text: string, radix: number = 10): number => Number.parseInt(text, radix);

export class Counter {
  count = 0;
}

export class Kind {
  readonly name = 'kind';
}

export const BOTH: string = PREFIX.concat(SUFFIX);

export const LIMIT: number = Number.POSITIVE_INFINITY;
