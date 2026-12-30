import { panic } from '@better-effect/kernel';
import type { IdSource } from '@better-effect/core';

const GOLDEN_GAMMA = 0x9e37_79b9;
const WORD_RANGE = 2 ** 32;
const BYTES_PER_WORD = 4;
const UUID_BYTES = 16;

/**
 * The options of `fakeIds`: the seed that decides the values.
 *
 * @see https://better-effect.dev/api/test/FakeIdsOptions
 */
export interface FakeIdsOptions {
  readonly seed: number;
}

function describeValue(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value);
  if (value === null || value === undefined) return String(value);
  if (typeof value === 'number' || typeof value === 'bigint' || typeof value === 'boolean') {
    return String(value);
  }
  return typeof value;
}

function mixWord(state: number): number {
  let word = state ^ (state >>> 16);
  word = Math.imul(word, 0x21f0_aaad);
  word ^= word >>> 15;
  word = Math.imul(word, 0x735a_2d97);
  return (word ^ (word >>> 15)) >>> 0;
}

function rotateLeft(word: number, count: number): number {
  return ((word << count) | (word >>> (32 - count))) >>> 0;
}

function wordStream(seed: number): () => number {
  const low = seed >>> 0;
  const high = Math.floor(seed / WORD_RANGE) >>> 0;
  let first = mixWord(low + GOLDEN_GAMMA);
  let second = mixWord(low + 2 * GOLDEN_GAMMA);
  let third = mixWord(high + GOLDEN_GAMMA);
  let fourth = mixWord(high + 2 * GOLDEN_GAMMA);
  return () => {
    const word = Math.imul(rotateLeft(Math.imul(second, 5), 7), 9) >>> 0;
    const shifted = second << 9;
    third ^= first;
    fourth ^= second;
    second ^= third;
    first ^= fourth;
    third ^= shifted;
    fourth = rotateLeft(fourth, 11);
    return word;
  };
}

function takeBytes(nextWord: () => number, length: number): Uint8Array {
  if (!Number.isSafeInteger(length) || length < 0) {
    const shown = describeValue(length);
    return panic(
      new RangeError(`randomBytes: length must be a whole number of 0 or more, got ${shown}`),
    );
  }
  const bytes = new Uint8Array(length);
  let word = 0;
  for (let index = 0; index < length; index += 1) {
    word = index % BYTES_PER_WORD === 0 ? nextWord() : word >>> 8;
    bytes[index] = word;
  }
  return bytes;
}

function formatUUID(bytes: Uint8Array): string {
  const versioned = Uint8Array.from(bytes, (byte, index) => {
    if (index === 6) return (byte & 0x0f) | 0x40;
    return index === 8 ? (byte & 0x3f) | 0x80 : byte;
  });
  const hex = Array.from(versioned, (byte) => byte.toString(16).padStart(2, '0')).join('');
  const parts = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20)];
  return [...parts, hex.slice(20)].join('-');
}

/**
 * Makes an `IdSource` for tests: the same seed gives the same values in the same order.
 *
 * @see https://better-effect.dev/api/test/fakeIds
 */
export function fakeIds(options: FakeIdsOptions): IdSource {
  const { seed } = options;
  if (!Number.isSafeInteger(seed)) {
    const shown = describeValue(seed);
    return panic(new RangeError(`fakeIds: seed must be a safe integer, got ${shown}`));
  }
  const nextWord = wordStream(seed);
  return Object.freeze({
    randomUUID: () => formatUUID(takeBytes(nextWord, UUID_BYTES)),
    randomBytes: (length: number) => takeBytes(nextWord, length),
  });
}
