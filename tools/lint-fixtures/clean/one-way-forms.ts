import type { ParsedPath } from 'node:path';
import { settleSync } from '@better-effect/core';

export const collect = (items: readonly string[], sink: string[]): void => {
  for (const item of items) {
    sink.push(item);
  }
};

export const lastOf = (items: readonly string[]): string | undefined => items.at(-1);

export const snake = (text: string): string => text.replaceAll('-', '_');

export const attempt = (run: () => number): string => {
  const ran = settleSync(() => String(run()));
  return ran.kind === 'ok' ? ran.value : String(ran.defect);
};

export const copyOf = <Value>(value: Value): Value => structuredClone(value);

export type Located = ParsedPath;

export const delayed = async (): Promise<number> => Promise.resolve(1);

export const lengthOf = async (read: () => Promise<string>): Promise<number> => {
  const text = await read();
  return text.length;
};

export const limit = 3;

export const isMissing = (value: number): boolean => Number.isNaN(value);

export const parseCount = (text: string): number => Number.parseInt(text, 10);
