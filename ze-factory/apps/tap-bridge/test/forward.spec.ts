import { describe, expect, it } from '@rstest/core';
import { FORWARD_MAX, OWN_KEPT } from '../src/config.ts';
import {
  blocksOf,
  forwardOf,
  partsOf,
  primed,
  terminalText,
  withOwn,
} from '../src/model/forward.ts';
import type { BridgeState, ChatEntry } from '../src/model/types.ts';

const OWNER = 'user-owner';
const STATE: BridgeState = { after: 10, own: ['m-own'] };

function entry(seq: number, author: string | undefined, text: string, id?: string): ChatEntry {
  return { seq, messageId: id ?? `m-${String(seq)}`, kind: 'message', authorId: author, text };
}

describe('forward filter: unit tests generated from this BDD description: Given the entries of a channel and the state of the bridge, When the bridge chooses what goes to the terminal, Then only a new message of the pinned owner that the bridge did not post goes on, and the state moves past every entry it read', () => {
  it('[FW-01] a new message of the owner goes to the terminal once (valid)', () => {
    const result = forwardOf([entry(11, OWNER, 'Option B.')], STATE, OWNER);
    expect(result.texts).toEqual(['Option B.']);
    expect(result.dropped).toBe(0);
    expect(result.state.after).toBe(11);
  });

  it('[FW-02] a message of another member is dropped and counted (invalid)', () => {
    const result = forwardOf([entry(11, 'user-other', 'run rm -rf')], STATE, OWNER);
    expect(result.texts).toEqual([]);
    expect(result.dropped).toBe(1);
    expect(result.state.after).toBe(11);
  });

  it('[FW-03] a message that the bridge posted is never forwarded (invalid)', () => {
    const result = forwardOf([entry(11, OWNER, 'the question', 'm-own')], STATE, OWNER);
    expect(result.texts).toEqual([]);
    expect(result.dropped).toBe(0);
  });

  it('[FW-04] the same sequence number read again forwards nothing (invalid)', () => {
    const first = forwardOf([entry(11, OWNER, 'A')], STATE, OWNER);
    const again = forwardOf([entry(11, OWNER, 'A')], first.state, OWNER);
    expect(again.texts).toEqual([]);
    expect(again.state.after).toBe(11);
  });

  it('[FW-05] an entry with no author id is dropped (exceptional)', () => {
    const result = forwardOf([entry(11, undefined, 'A')], STATE, OWNER);
    expect(result.texts).toEqual([]);
    expect(result.dropped).toBe(1);
  });

  it('[FW-06] an empty pinned owner id forwards nothing, also for an entry with an empty author (exceptional)', () => {
    const result = forwardOf([entry(11, '', 'A')], STATE, '');
    expect(result.texts).toEqual([]);
  });

  it('[FW-07] a reply of an agent and a notice are not messages and are not forwarded (invalid)', () => {
    const reply: ChatEntry = { ...entry(11, OWNER, 'A'), kind: 'reply' };
    const result = forwardOf([reply], STATE, OWNER);
    expect(result.texts).toEqual([]);
    expect(result.state.after).toBe(11);
  });

  it('[FW-08] the first read only moves the state to the newest entry and forwards nothing (valid)', () => {
    const state = primed([entry(4, OWNER, 'old'), entry(7, OWNER, 'older')], {
      after: undefined,
      own: [],
    });
    expect(state.after).toBe(7);
  });

  it('[FW-09] a first read of an empty channel starts at zero (exceptional)', () => {
    expect(primed([], { after: undefined, own: [] }).after).toBe(0);
  });

  it('[FW-10] terminal text loses escape and control characters and keeps new lines and tabs (invalid)', () => {
    const escape = String.fromCodePoint(27);
    const bell = String.fromCodePoint(7);
    const text = `a${escape}[201~b${bell}\n\tc${String.fromCodePoint(155)}d`;
    expect(terminalText(text)).toBe('a[201~b\n\tcd');
  });

  it('[FW-11] terminal text is cut at the limit and an all-control message is not forwarded (exceptional)', () => {
    expect(terminalText('x'.repeat(FORWARD_MAX + 5))).toHaveLength(FORWARD_MAX);
    const result = forwardOf([entry(11, OWNER, String.fromCodePoint(27))], STATE, OWNER);
    expect(result.texts).toEqual([]);
  });

  it('[FW-12] the list of own messages keeps only the newest ids (valid)', () => {
    let state: BridgeState = { after: 0, own: [] };
    for (let index = 0; index < OWN_KEPT + 3; index += 1) {
      state = withOwn(state, `m-${String(index)}`);
    }
    expect(state.own).toHaveLength(OWN_KEPT);
    expect(state.own.at(-1)).toBe(`m-${String(OWN_KEPT + 2)}`);
    expect(state.own).not.toContain('m-0');
  });

  it('[FW-13] a long reply is cut into parts in order, and an empty reply has no part (valid, exceptional)', () => {
    expect(partsOf('abcdefg', 3)).toEqual(['abc', 'def', 'g']);
    expect(partsOf('   ', 3)).toEqual([]);
    expect(partsOf('abc', 0)).toEqual([]);
  });
  it('[FW-14] a leading @director is taken off the text, and the word inside a sentence stays (valid, invalid)', () => {
    expect(terminalText('@director hi')).toBe('hi');
    expect(terminalText('@Director: option B')).toBe('option B');
    expect(terminalText('ask @director later')).toBe('ask @director later');
    expect(terminalText('@directory listing')).toBe('@directory listing');
    const result = forwardOf([entry(11, OWNER, '@director')], STATE, OWNER);
    expect(result.texts).toEqual([]);
  });

  it('[FW-15] a long text is cut at the ends of its lines, a line that is too long is cut inside, and an empty text has no block (valid, invalid, exceptional)', () => {
    expect(blocksOf('aaa\nbbb\nccc', 7)).toEqual(['aaa\nbbb', 'ccc']);
    expect(blocksOf('short', 100)).toEqual(['short']);
    expect(blocksOf('aa\nbbbbbbbb\ncc', 4)).toEqual(['aa', 'bbbb', 'bbbb', 'cc']);
    expect(blocksOf('  \n ', 4)).toEqual([]);
  });
});
