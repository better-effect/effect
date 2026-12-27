import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

const NO_VALID = 'the config file has no valid ';
const LONG = 'g'.repeat(65_536);

function outcomeOf(name: string, count: number): { readonly ok: boolean; readonly text: string } {
  const odd = Object.fromEntries(Array.from({ length: count }, (_, i) => [`odd${i}`, 1]));
  const gates = { [name]: { limitMinutes: 5, ...odd } };
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), gates }));
  return found.kind === 'failure'
    ? { ok: false, text: found.error.message }
    : { ok: true, text: '' };
}

function fullMessage(name: string, count: number): string {
  const paths = Array.from({ length: count }, (_, i) => `gates.${name}.odd${i} (an unknown key)`);
  return `${NO_VALID}${paths.join(', ')}`;
}

describe('temporary: very long unknown-key messages', () => {
  it('accepts the long gate name with no extra key', () => {
    expect(outcomeOf(LONG, 0).ok).toBe(true);
  });

  for (const count of [1, 2]) {
    it(`names every path of the long gate name with ${count} extra keys`, () => {
      expect(outcomeOf(LONG, count).text === fullMessage(LONG, count)).toBe(true);
    });
  }

  it('gives one bounded usage error for the long gate name with 8192 extra keys', () => {
    const { ok, text } = outcomeOf(LONG, 8192);
    expect(ok).toBe(false);
    expect(text.startsWith(`${NO_VALID}gates.${LONG}.odd0 (an unknown key), `)).toBe(true);
    expect(text.length).toBeLessThan(2 ** 27);
    expect(/, and \d+ more$/u.test(text.slice(-40))).toBe(true);
  });

  for (const count of [0, 1, 2, 150_000]) {
    it(`names every path of a short gate name with ${count} extra keys`, () => {
      const { ok, text } = outcomeOf('example', count);
      expect(ok).toBe(count === 0);
      expect(text === (count === 0 ? '' : fullMessage('example', count))).toBe(true);
    });
  }

  it('gives a usage error when the first path alone is over the bound', () => {
    const { ok, text } = outcomeOf('g'.repeat(2 ** 26), 2);
    expect(ok).toBe(false);
    // a boolean, so that a failure does not print a message of 130 million characters
    expect(text === `${NO_VALID}2 names too long to show`).toBe(true);
  });
});
