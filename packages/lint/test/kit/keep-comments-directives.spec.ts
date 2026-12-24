import { describe, expect, it } from '@rstest/core';
import {
  IGNORE_COMMENT,
  NEXT_LINE,
  fixed,
  outcome,
  replacingProbe,
  untouched,
} from './keep-comments-support.ts';

const STACK_HEIGHT = 1_000;
const STACK_LIMIT_MS = 2_000;
const CASE_TIMEOUT_MS = 120_000;
const IGNORE = `// ${['@ts', 'ignore'].join('-')}`;
const IGNORE_LINE = `${IGNORE}\n`;
const LINE_BREAKS: readonly string[] = ['\r\n', '\r', '\u2028'];

const rule = replacingProbe('next(a)');

describe('a stack of next-line directives above the statement', () => {
  it(
    '[KM-50] a line comment moves above a stack of 1,000 directives in bounded time',
    () => {
      const stack = IGNORE_LINE.repeat(STACK_HEIGHT);
      const started = performance.now();
      const { output } = fixed(rule, `${stack}old(a // why\n);`);
      const elapsed = performance.now() - started;
      expect(output).toBe(`// why\n${stack}next(a);`);
      expect(elapsed).toBeLessThan(STACK_LIMIT_MS);
    },
    CASE_TIMEOUT_MS,
  );

  it('[KM-51][regression] a line comment lands above two directives, and the lower one still holds', () => {
    const { output, messages } = fixed(
      replacingProbe('next(missing, 1)'),
      `${IGNORE_LINE}${NEXT_LINE}old(missing, // why\n  1);`,
      { directivesChecked: true },
    );
    expect(output).toBe(`// why\n${IGNORE_LINE}${NEXT_LINE}next(missing, 1);`);
    expect(messages).toStrictEqual([]);
  });

  it('[KM-52][regression] a directive with an empty line below it is no part of the stack', () => {
    const outputs = ['', IGNORE_LINE].map(
      (adjacent) => fixed(rule, `${IGNORE_LINE}\n${adjacent}old(a // why\n);`).output,
    );
    expect(outputs).toStrictEqual([
      `${IGNORE_LINE}\n// why\nnext(a);`,
      `${IGNORE_LINE}\n// why\n${IGNORE_LINE}next(a);`,
    ]);
  });

  it('[KM-53][regression] withholds a fix when code stands between two stacked directives', () => {
    const code = `${IGNORE_LINE}first(); ${IGNORE_LINE}old(a // why\n);`;
    expect(outcome(rule, code)).toStrictEqual(untouched(code));
  });

  it('[KM-54][regression] withholds a fix when two directives end on one line', () => {
    const code = `${IGNORE_COMMENT} ${IGNORE_LINE}old(a // why\n);`;
    expect(outcome(rule, code)).toStrictEqual(untouched(code));
  });

  it('[KM-55][regression] each line terminator below a directive counts as one line break', () => {
    const outputs = LINE_BREAKS.map(
      (lineBreak) => fixed(rule, `${IGNORE}${lineBreak}old(a // why\n);`).output,
    );
    expect(outputs).toStrictEqual(
      LINE_BREAKS.map((lineBreak) => `// why\n${IGNORE}${lineBreak}next(a);`),
    );
  });

  it('[KM-56][regression] a block directive over two lines counts by its last line', () => {
    const block = `/* ${['@ts', 'ignore'].join('-')}\n   probe */\n`;
    expect(fixed(rule, `${block}old(a // why\n);`).output).toBe(`// why\n${block}next(a);`);
  });
});
