import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_OPTIONS, OPTIONS_KEY, optionsOf } from '../src/model/options.ts';
import { messageOf } from '../src/model/types.ts';

const CONFIG_FILE = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');

function problemOf(section: unknown): string {
  const read = optionsOf({ [OPTIONS_KEY]: section });
  return read.kind === 'ok' ? '' : messageOf(read);
}

describe('options of the bridge: unit tests generated from this BDD description: Given the config file of the repository, When the bridge reads its section, Then an absent section or key takes the default, each key can give the old behaviour back, and a wrong value stops the start and is named', () => {
  it('[OP-01] no section gives the defaults, and the file of the repository holds a full valid section (valid)', () => {
    expect(optionsOf({})).toEqual({ kind: 'ok', value: DEFAULT_OPTIONS });
    const root: unknown = JSON.parse(readFileSync(CONFIG_FILE, 'utf8'));
    expect(optionsOf(root)).toEqual({ kind: 'ok', value: DEFAULT_OPTIONS });
  });

  it('[OP-02] a key replaces its default only (valid)', () => {
    const read = optionsOf({ [OPTIONS_KEY]: { deskCheckSeconds: 0, parallelFeeds: false } });
    expect(read).toEqual({
      kind: 'ok',
      value: { ...DEFAULT_OPTIONS, deskCheckSeconds: 0, parallelFeeds: false },
    });
  });

  it('[OP-03] a wrong type, a part of a number and a number below the least are named (invalid)', () => {
    expect(problemOf({ pollSeconds: 0, statusSeconds: 1.5, wakeOnReply: 'yes' })).toBe(
      'the config file has no valid chatBridge.pollSeconds, chatBridge.statusSeconds, chatBridge.wakeOnReply',
    );
  });

  it('[OP-04] a section that is no object is refused (exceptional)', () => {
    expect(problemOf([])).toBe('the config file has no valid chatBridge');
  });

  it('[CKNK-10] an unknown key in the section is refused and named by its path, after a wrong value (invalid)', () => {
    expect(problemOf({ pollSecond: 3, statusSeconds: 0 })).toBe(
      'the config file has no valid chatBridge.statusSeconds, chatBridge.pollSecond (an unknown key)',
    );
  });

  it('[CKNK-11] an unknown key alone in the section is refused and named by its path (invalid)', () => {
    expect(problemOf({ pollSecond: 3 })).toBe(
      'the config file has no valid chatBridge.pollSecond (an unknown key)',
    );
  });
});
