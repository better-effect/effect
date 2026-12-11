export const hasOne = (list: readonly number[]): boolean => list.includes(1);

export const startsA = (text: string): boolean => text.startsWith('a');

export const firstMatch = (text: string): RegExpExecArray | null => /a/.exec(text);

export const firstBig = (list: readonly number[]): number | undefined =>
  list.find((item) => item > 1);

export const sum = (list: readonly number[]): number => {
  let total = 0;
  for (const item of list) {
    total += item;
  }
  return total;
};

export type Format = (value: number) => string;

export declare function pick(value: string): string;
export declare function pick(value: number): number;
export declare function other(): void;

export const pad = (text: string, width = 2): string => text.padStart(width);
