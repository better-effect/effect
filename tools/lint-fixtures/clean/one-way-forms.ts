import type { ParsedPath } from 'node:path';

export const collect = (items: readonly string[], sink: string[]): void => {
  for (const item of items) {
    sink.push(item);
  }
};

export const lastOf = (items: readonly string[]): string | undefined => items.at(-1);

export const snake = (text: string): string => text.replaceAll('-', '_');

export const attempt = (run: () => number): string => {
  try {
    return String(run());
  } catch (error) {
    return String(error);
  }
};

export const copyOf = <Value>(value: Value): Value => structuredClone(value);

export type Located = ParsedPath;

export const delayed = async (): Promise<number> =>
  new Promise((resolve, reject) => {
    if (Math.random() > 1) {
      reject(new TypeError('never'));
    } else {
      resolve(1);
    }
  });

export const lengthOf = async (read: () => Promise<string>): Promise<number> => {
  const text = await read();
  return text.length;
};

export const limit = 3;

export const isMissing = (value: number): boolean => Number.isNaN(value);

export const parseCount = (text: string): number => Number.parseInt(text, 10);
