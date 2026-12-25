import { describe, expect, it } from '@rstest/core';
import { ghCallKind, gitCallKind } from '../src/call-kind.ts';

const SECRET = `ghx_${'a1B2'.repeat(9)}`;

function gitOf(...args: readonly string[]): string | undefined {
  return gitCallKind({ command: '/usr/bin/git', args });
}

describe('the kind of a call: unit tests generated from this BDD description: Given a command, When its kind is asked for, Then a git call has its first word from a closed list, a gh call has the kind of its reader when it is made of words, every other command has none, and no argument ever gets into a kind', () => {
  it('[CALK-01] a git call is named by its first word, behind the options with a value (valid)', () => {
    expect(gitOf('fetch', 'origin')).toBe('git.fetch');
    expect(gitOf('-C', '/tree', '-c', 'a.b=c', '--no-pager', 'rev-parse', 'HEAD')).toBe(
      'git.rev-parse',
    );
    expect(ghCallKind(() => 'issues.comments.list')({ command: 'gh', args: [] })).toBe(
      'gh.issues.comments.list',
    );
  });

  it('[CALK-02] another command has no kind (invalid)', () => {
    expect(gitCallKind({ command: 'pnpm', args: ['fetch'] })).toBeUndefined();
    expect(ghCallKind(() => 'x')({ command: 'git', args: [] })).toBeUndefined();
  });

  it('[CALK-03] an unknown word, no word and a kind with a token are other, and the text is lost (exceptional)', () => {
    expect([gitOf(SECRET), gitOf(), gitOf('-C')]).toStrictEqual([
      'git.other',
      'git.other',
      'git.other',
    ]);
    for (const kind of [SECRET, '', 'a sentence', 'a'.repeat(61)]) {
      expect(ghCallKind(() => kind)({ command: 'gh', args: [] })).toBe('gh.other');
    }
  });
});
