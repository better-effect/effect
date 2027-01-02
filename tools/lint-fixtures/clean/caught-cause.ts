import { panic } from '@better-effect/core';

export const parseWithCause = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch (error) {
    return panic(new TypeError('invalid json', { cause: error }));
  }
};

export const settled = new Promise<number>((resolve) => {
  resolve(1);
});

export const counted = (): number => {
  let sum = 0;
  try {
    sum += 1;
  } finally {
    sum += 1;
  }
  return sum;
};
