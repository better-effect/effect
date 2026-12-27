import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

const NO_VALID = 'the config file has no valid ';
const UNKNOWN = ' (an unknown key)';
const SIZES = [12, 24_117_248, 2 ** 25];

function messageOf(more: Readonly<Record<string, unknown>>): string {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...more }));
  return found.kind === 'failure' ? found.error.message : '';
}

function short(message: string, gate: string): string {
  return message.replaceAll(gate, 'G').replace(NO_VALID, '');
}

function namesAll(text: string, names: readonly string[]): boolean {
  return names.every((name) => text.includes(name)) && !text.includes(' more');
}

describe('long gate names', () => {
  it.each(SIZES)('names a wrong value and typos at the gate and root, length %i', (size) => {
    const gate = 'g'.repeat(size);
    const gates = { [gate]: { limitMinutes: 0, firstTypo: 1 } };
    const text = short(messageOf({ gates, secondTypo: 2 }), gate);
    expect(namesAll(text, ['limitMinutes', `firstTypo${UNKNOWN}`, `secondTypo${UNKNOWN}`])).toBe(
      true,
    );
  });

  it.each(SIZES)('names two typos of one gate in both orders, length %i', (size) => {
    const gate = 'g'.repeat(size);
    for (const typos of [
      { firstTypo: 1, secondTypo: 2 },
      { secondTypo: 2, firstTypo: 1 },
    ]) {
      const gates = { [gate]: { limitMinutes: 0, ...typos } };
      const text = short(messageOf({ gates }), gate);
      expect(namesAll(text, ['limitMinutes', 'firstTypo', 'secondTypo'])).toBe(true);
    }
  });

  it.each([1, 2, 1024, 8192])('names each of %i extra fields of a long gate', (count) => {
    const gate = 'g'.repeat(65_536);
    const extra = Object.fromEntries(
      Array.from({ length: count }, (_, at) => [`odd${String(at)}`, 1]),
    );
    const text = short(messageOf({ gates: { [gate]: { limitMinutes: 5, ...extra } } }), gate);
    expect(namesAll(text, ['odd0', `odd${String(count - 1)}`])).toBe(true);
  });

  it('counts the names that cannot fit, and still names a later short one', () => {
    const gate = 'g'.repeat(2 ** 26);
    const gates = { [gate]: { limitMinutes: 5, firstTypo: 1 } };
    expect(messageOf({ gates, secondTypo: 2 })).toBe(`${NO_VALID}secondTypo${UNKNOWN}, and 1 more`);
    expect(messageOf({ gates })).toBe(`${NO_VALID}1 names too long to show`);
  });
});
