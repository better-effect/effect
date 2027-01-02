import { panic, settleSync } from '@better-effect/core';

export const parseWithCause = (text: string): unknown => {
  const parsed = settleSync((): unknown => JSON.parse(text));
  return parsed.kind === 'ok'
    ? parsed.value
    : panic(new TypeError('invalid json', { cause: parsed.defect }));
};

export const settled: Promise<number> = Promise.resolve(1);

export const counted = (): number => {
  let sum = 0;
  try {
    sum += 1;
  } finally {
    sum += 1;
  }
  return sum;
};
