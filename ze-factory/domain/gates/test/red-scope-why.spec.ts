import { describe, expect, it } from '@rstest/core';
import { redScopeWhy } from '../src/gates.ts';

describe('the finding of the red scope gate: unit tests generated from this BDD description: Given the output of the red scope check, When the gate fails, Then the finding names the files outside the scope and each line that starts with red-scope, at most 8 lines of 200 characters, with the count of the rest, and an output with no such line gives the plain text', () => {
  it('[RSW-01] the lines that start with red-scope are named, and the fix and guide lines are left out (valid)', () => {
    const out = [
      'RED scope (Q42, Q43): all files changed since 9eeef43 are in scope',
      'red-scope: src/a.ts:5 holds logic in a RED stub.',
      'Fix: replace the body with the stub. GREEN writes the logic.',
      'Guide: ai-sdlc/repository/knowledge/stubs.md',
      'red-scope: src/b.ts:6 holds logic in a RED stub.',
    ].join('\n');
    expect(redScopeWhy(out)).toBe(
      'the red scope check failed: red-scope: src/a.ts:5 holds logic in a RED stub. | red-scope: src/b.ts:6 holds logic in a RED stub.',
    );
  });

  it('[RSW-02] the files outside the scope are named up to the first empty line (valid)', () => {
    const out = 'RED scope: files outside RED scope since abc:\na.json\nb.json\n\nlater';
    expect(redScopeWhy(out)).toBe(
      'the red scope check failed: RED scope: files outside RED scope since abc: | a.json | b.json',
    );
  });

  it('[RSW-03] more than 8 lines are cut with the count of the rest, a long line is cut, and an output with no line gives the plain text (invalid, exceptional)', () => {
    const many = Array.from(
      { length: 11 },
      (_, at) => `red-scope: f${String(at)}.ts ${'x'.repeat(300)}`,
    );
    const why = redScopeWhy(many.join('\r\n'));
    expect(why).toContain('| and 3 more in the log');
    expect(why.split(' | ')[1]).toHaveLength(200);
    expect(redScopeWhy('')).toBe('the red scope check failed');
    expect(redScopeWhy('[ELIFECYCLE] Command failed')).toBe('the red scope check failed');
  });
});
