import { describe, expect, it } from '@rstest/core';
import { outputAfter, START_EXIT_MAX, startExitReason } from '../src/session-exit.ts';

const LINE = "/bin/sh -c 'cd \"$1\" && shift && exec \"$@\"' ad-start '/r' 'grok' '-m' 'm'";

describe('session exit: unit tests generated from this BDD description: Given the screen of a terminal after the harness line was typed, When the lines after the last echo of that line are read, Then the output of the harness is the non-blank lines before the prompt, a wrapped echo is found, a screen with no echo says nothing, and the reason is the first line, trimmed to 300 characters', () => {
  it('[ADSX-01] the lines between the echo of the harness line and the prompt are the output of the harness (valid)', () => {
    const screen = `➜ x ${LINE}\n  Error: bad flag  \n\nsecond\n➜ x `;
    expect(outputAfter(screen, LINE)).toStrictEqual(['Error: bad flag', 'second']);
  });

  it('[ADSX-02] a screen with the prompt only after the echo has no output, and a lone line with no prompt yet is not taken as output (invalid, exceptional)', () => {
    expect(outputAfter(`➜ x ${LINE}\n➜ x `, LINE)).toStrictEqual([]);
    expect(outputAfter(`➜ x ${LINE}\nError: bad flag`, LINE)).toStrictEqual([]);
    expect(outputAfter(`➜ x ${LINE}\n\n\n`, LINE)).toStrictEqual([]);
  });

  it('[ADSX-03] a screen without the echo of the line says nothing (invalid)', () => {
    expect(outputAfter('➜ x \nad-env-ok-n1\n➜ x ', LINE)).toBeUndefined();
    expect(outputAfter('', LINE)).toBeUndefined();
  });

  it('[ADSX-04] an echo that the terminal wrapped over rows is found, and only the last echo counts (valid)', () => {
    const wrapped = `➜ x ${LINE.slice(0, 20)}\n${LINE.slice(20, 50)}\r\n${LINE.slice(50)}\r\n`;
    const screen = `${wrapped}old output\n➜ x ${LINE}\r\nOops: gone\r\n➜ x `;
    expect(outputAfter(screen, LINE)).toStrictEqual(['Oops: gone']);
    expect(outputAfter(`${wrapped}Oops: gone\n➜ x `, LINE)).toStrictEqual(['Oops: gone']);
  });

  it('[ADSX-05] the reason is the first non-blank line, trimmed, with at most 300 characters (valid, exceptional)', () => {
    expect(START_EXIT_MAX).toBe(300);
    expect(startExitReason(['  first  ', 'second'])).toBe('first');
    expect(startExitReason(['x'.repeat(301)])).toBe('x'.repeat(300));
    expect(startExitReason([])).toBe('');
  });
});
