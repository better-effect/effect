import { describe, expect, it } from '@rstest/core';
import { TEMPLATES } from '../src/generate.ts';

const PACKAGES_STYLE = { importStyle: 'packages', extension: '.ts' } as const;

const generatedLines = (id: keyof typeof TEMPLATES): readonly string[] =>
  TEMPLATES[id].text(PACKAGES_STYLE).split('\n');

describe('generated message lines keep their exact text', () => {
  it('[TL-1793-1] [regression] the duration template keeps its parse message line', () => {
    expect(generatedLines('src/migrated/duration.ts')).toContain(
      '      throw new Error(`parseDurationMs: cannot read "${text}"`);',
    );
  });

  it('[TL-1793-2] [regression] the lambda template keeps its abandoned message line', () => {
    expect(generatedLines('airlocks/lambda.ts')).toContain(
      '              reject(new Error(`lambda: abandoned ${String(options.abandonAfter)} ms after the deadline`));',
    );
  });

  it('[TL-1793-3] [regression] the main template keeps its six message lines', () => {
    const lines = generatedLines('airlocks/main.ts');
    const expected = [
      '      const reason = `must be an integer from 0 to ${MAX_EXIT_CODE}`;',
      '      throw new RangeError(`exitCode.${name} ${reason}, got ${String(code)}`);',
      '    const range = `from 0 to ${MAX_EXIT_TIMEOUT}`;',
      '    throw new RangeError(`exitTimeout must be a finite number of ms ${range}, got ${exitTimeout}`);',
      '      controller.abort(new Error(`runMain: stopped by ${signal}`));',
      '    defect: new Error(`runMain: shutdown took longer than ${exitTimeout} ms`),',
    ];
    expect(expected.filter((line) => !lines.includes(line))).toEqual([]);
  });
});
