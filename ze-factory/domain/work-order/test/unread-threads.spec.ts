import { describe, expect, it } from '@rstest/core';
import type { InputFile } from '../src/inputs.ts';
import { THREADS_FILE } from '../src/thread-inputs.ts';
import { unreadThreadsOf } from '../src/unread-threads.ts';

function listOf(text: string, name = THREADS_FILE): readonly InputFile[] {
  return [{ name, path: `inputs/${name}`, what: 'w', text }];
}

const failedWith = (error: string | null): readonly InputFile[] =>
  listOf(JSON.stringify({ pull: 4, threads: null, error }));

describe('a merge with unread threads: unit tests generated from this BDD description: Given the inputs of an order, When the threads of the PR hold an error after the second read, Then a merge order ends with the cause of the read (UTH-01), each other state and a good read go on (UTH-02), and a missing or broken file goes on (UTH-03)', () => {
  it('[UTH-01] a merge ends with the cause and the error (valid)', () => {
    expect(unreadThreadsOf('merge', failedWith('outage: 502'))).toStrictEqual({
      cause: 'snapshot-unreadable',
      detail: 'pr-threads.json: outage: 502',
    });
    expect(unreadThreadsOf('merge', failedWith('rate-limited: wait'))?.cause).toBe('rate-limited');
  });

  it('[UTH-02] another state and a good read go on (invalid)', () => {
    expect(unreadThreadsOf('code-review', failedWith('outage: 502'))).toBeUndefined();
    expect(unreadThreadsOf('merge', failedWith(null))).toBeUndefined();
  });

  it('[UTH-03] no file, a file of another name and a file that is no object go on (exceptional)', () => {
    expect(unreadThreadsOf('merge', [])).toBeUndefined();
    expect(unreadThreadsOf('merge', listOf('{"error":"x"}', 'other.json'))).toBeUndefined();
    expect(unreadThreadsOf('merge', listOf('no json'))).toBeUndefined();
    expect(unreadThreadsOf('merge', listOf('null'))).toBeUndefined();
  });
});
