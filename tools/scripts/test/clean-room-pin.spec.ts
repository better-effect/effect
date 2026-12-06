import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { EFFECT_PIN } from '../export-drift-report.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const GATE_CLONE = 'effect-src';
const OTHER_CLONE = 'effect-4.2.0';
const OLD_PIN = '584c9e090c744210543fae05d03ef1082a0f5489';
const CHECKOUT = /git -C ai-plans\/upstream\/([\w.-]+) checkout\s+([0-9a-f]{7,40})\b/gu;
const PINNED_FILES: readonly string[] = Object.freeze([
  '.github/workflows/ci.yml',
  '.github/workflows/merge-queue.yml',
  'docs/process.md',
  'docs/agent-guide/prerequisites.md',
]);

const checkoutOf = (clone: string, commit: string): string =>
  `git -C ai-plans/upstream/${clone} checkout ${commit}`;

function pinProblems(text: string): readonly string[] {
  const checkouts = [...text.matchAll(CHECKOUT)].map(([, clone = '', commit = '']) => ({
    clone,
    commit,
  }));
  const gate = checkouts.filter(({ clone }) => clone === GATE_CLONE).length;
  return [
    ...(gate === 1 ? [] : [`expected one checkout of ${GATE_CLONE}, found ${String(gate)}`]),
    ...checkouts
      .filter(({ commit }) => commit !== EFFECT_PIN)
      .map(({ clone, commit }) => `${clone} checks out ${commit}, not the pin`),
  ];
}

describe('[clean-room-pin] the clean-room reference commit', () => {
  it.each(PINNED_FILES)(
    '[CP-01] %s has one gate checkout and every checkout names the pin',
    (file) => {
      expect(pinProblems(readFileSync(path.join(REPO_ROOT, file), 'utf8'))).toStrictEqual([]);
    },
  );

  it('[CP-02] [regression] a text with one gate checkout at the pin has no problem', () => {
    expect(pinProblems(`run: ${checkoutOf(GATE_CLONE, EFFECT_PIN)}\n`)).toStrictEqual([]);
  });

  it('[CP-02] [regression] another clone at the pin beside the gate checkout has no problem', () => {
    const text = `${checkoutOf(GATE_CLONE, EFFECT_PIN)}\n${checkoutOf(OTHER_CLONE, EFFECT_PIN)}\n`;
    expect(pinProblems(text)).toStrictEqual([]);
  });

  it('[CP-02] [regression] a text without a gate checkout is reported', () => {
    expect(pinProblems('no clone here\n')).toStrictEqual([
      `expected one checkout of ${GATE_CLONE}, found 0`,
    ]);
  });

  it('[CP-02] [regression] two gate checkouts are reported', () => {
    const text = `${checkoutOf(GATE_CLONE, EFFECT_PIN)}\n${checkoutOf(GATE_CLONE, EFFECT_PIN)}\n`;
    expect(pinProblems(text)).toStrictEqual([`expected one checkout of ${GATE_CLONE}, found 2`]);
  });

  it('[CP-02] [regression] a gate checkout at another commit is reported', () => {
    expect(pinProblems(checkoutOf(GATE_CLONE, OLD_PIN))).toStrictEqual([
      `${GATE_CLONE} checks out ${OLD_PIN}, not the pin`,
    ]);
  });

  it('[CP-02] [regression] a shortened pin is not the pin in full', () => {
    const short = EFFECT_PIN.slice(0, 7);
    expect(pinProblems(checkoutOf(GATE_CLONE, short))).toStrictEqual([
      `${GATE_CLONE} checks out ${short}, not the pin`,
    ]);
  });

  it('[CP-02] [regression] another clone at an old commit is reported beside a good gate checkout', () => {
    const text = `${checkoutOf(GATE_CLONE, EFFECT_PIN)}\n${checkoutOf(OTHER_CLONE, OLD_PIN)}\n`;
    expect(pinProblems(text)).toStrictEqual([`${OTHER_CLONE} checks out ${OLD_PIN}, not the pin`]);
  });
});
