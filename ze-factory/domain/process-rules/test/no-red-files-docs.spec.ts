import { describe, expect, it } from '@rstest/core';
import { realText } from '@better-effect/zf-testkit';

const STATED_LINE = '`RED files: none`';

function lineWith(words: string, ...segments: readonly string[]): string | undefined {
  return realText(...segments)
    .split('\n')
    .find((line) => line.includes(words));
}

describe('process files of a plan with no RED files', () => {
  it('[NRF-01] the rules of a plan with no RED files name the exact line to write', () => {
    const repair = lineWith('lists are empty', 'common-knowledge', 'pipeline', 'rename-repair.md');
    const files = ['responsibilities', 'plan', 'list-the-files.md'];
    expect(repair).toContain(STATED_LINE);
    expect(lineWith('list no test files', ...files)).toContain(STATED_LINE);
    expect(lineWith('plan a rename repair', ...files)).toContain(STATED_LINE);
  });
});
