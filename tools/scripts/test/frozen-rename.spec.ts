import { describe, expect, it } from '@rstest/core';
import {
  LINE_ADDED,
  LINE_REMOVED,
  RENAME_TRAILER_KEY,
  applyRenames,
  explainChange,
  firstUnexplained,
  parseRenameTrailer,
} from '../frozen-rename.ts';
import type { Rename } from '../frozen-rename.ts';
import { messageOf, valueOf } from '@better-effect/tools-test-support/api-map-results';

const swap = (oldName: string, newName: string): Rename => ({ oldName, newName });

const MALFORMED: readonly string[] = [
  'messageId messageID',
  'a -> ',
  ' -> b',
  '',
  'a.b -> c',
  'a -> b.c',
  'a -> a',
  '1a -> b',
  'a -> 2b',
  'a -> b -> c',
  'a-b -> c',
];

describe('parseRenameTrailer', () => {
  it('[RN-01] a trailer with two different identifiers is read into the old and the new name', () => {
    expect(RENAME_TRAILER_KEY).toBe('Rename-only');
    expect(valueOf(parseRenameTrailer('messageId -> messageID'))).toEqual(
      swap('messageId', 'messageID'),
    );
    expect(valueOf(parseRenameTrailer('  nowMs   ->   now  '))).toEqual(swap('nowMs', 'now'));
    expect(valueOf(parseRenameTrailer('$a -> _b9'))).toEqual(swap('$a', '_b9'));
  });

  it('[RN-02] each malformed trailer is refused and the message quotes the text (invalid)', () => {
    for (const text of MALFORMED) {
      const outcome = parseRenameTrailer(text);
      expect({ text, kind: outcome.kind }).toEqual({ text, kind: 'failure' });
      expect(messageOf(outcome)).toContain(`"${text}"`);
    }
  });
});

describe('applyRenames', () => {
  it('[RN-03] an old name inside a longer identifier is not touched', () => {
    const text = 'const nowMs = knowMsg + nowMsgs + $nowMs + nowMs_ + nowMs;\n';
    expect(applyRenames(text, [swap('nowMs', 'now')])).toBe(
      'const now = knowMsg + nowMsgs + $nowMs + nowMs_ + now;\n',
    );
  });

  it('[RN-04] underscore and dollar count as identifier characters and special characters are literal', () => {
    expect(applyRenames('a_ _a $a a$ a', [swap('a', 'b')])).toBe('a_ _a $a a$ b');
    expect(applyRenames('x $a $ab a$a', [swap('$a', 'b')])).toBe('x b $ab a$a');
  });

  it('[RN-05] two names are applied in one pass and never chained', () => {
    expect(applyRenames('a b a', [swap('a', 'b'), swap('b', 'c')])).toBe('b c b');
  });

  it('[RN-06] an empty list leaves the text as it is (exceptional)', () => {
    const text = 'const a = 1;\n';
    expect(applyRenames(text, [])).toBe(text);
    expect(applyRenames('', [swap('a', 'b')])).toBe('');
  });
});

describe('firstUnexplained', () => {
  it('[RN-07] the first line with another token is returned with its line and token', () => {
    const expected = 'one\ntwo x three\nfour q\n';
    expect(firstUnexplained(expected, expected)).toBeUndefined();
    expect(firstUnexplained(expected, 'one\ntwo y three\nfour z\n')).toEqual({
      line: 2,
      token: 'y',
    });
  });

  it('[RN-08] a line count that differs is reported as an added or a removed line (invalid)', () => {
    expect(firstUnexplained('a\nb\n', 'a\nb\nc\n')).toEqual({ line: 3, token: LINE_ADDED });
    expect(firstUnexplained('a\nb\nc\n', 'a\nb\n')).toEqual({ line: 3, token: LINE_REMOVED });
    expect(firstUnexplained('', 'a\n')).toEqual({ line: 1, token: LINE_ADDED });
  });
});

describe('explainChange', () => {
  const before = 'const messageId = 1;\nuse(messageId);\n';
  const after = 'const messageID = 1;\nuse(messageID);\n';

  it('[RN-09] a swap is accepted with its own names and refused with none or other names', () => {
    expect(explainChange(before, after, [swap('messageId', 'messageID')])).toBeUndefined();
    expect(explainChange(before, after, [])).toEqual({ line: 1, token: 'messageID' });
    expect(explainChange(before, after, [swap('other', 'another')])).toEqual({
      line: 1,
      token: 'messageID',
    });
    expect(explainChange(before, before, [])).toBeUndefined();
  });
});
