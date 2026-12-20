import { describe, expect, it } from '@rstest/core';
import {
  deniedOf,
  freshOf,
  isSafeDialog,
  keyVariablesSet,
} from '../agent-director/src/harness/contract.ts';
import type { Dialog } from '../agent-director/src/harness/contract.ts';
import { fakeHarness } from '../agent-director/src/harness/fake.ts';
import { NO_DENIED } from '../agent-director/src/guarded-env.ts';
import { isHarnessID } from '../agent-director/src/model.ts';

function dialog(name: string, source: string): Dialog {
  return { name, patterns: [new RegExp(source, 'iu')], keys: ['enter'], when: 'start' };
}

describe('harness contract: unit tests generated from this BDD description: Given the helpers of the harness contract, When an id, a dialog, a list of denied names and a list of key variables are checked, Then an open slug is an id and other text is not (HCT-01), a dialog that would allow or approve is not safe (HCT-02), the denied lists are joined without duplicates (HCT-03), the key variables are named by plugin in sorted order and blank values are not named (HCT-04), and a global pattern is copied without its sticky flags (HCT-05)', () => {
  it('[HCT-01] an open lower-case slug is a harness id; an empty text, an upper-case text, a text with a space and a non-string are not (valid)', () => {
    expect(['claude', 'pi', 'my-agent-2'].map((text) => isHarnessID(text))).toStrictEqual([
      true,
      true,
      true,
    ]);
    expect(
      ['', 'Pi', 'a b', '1pi', 'a'.repeat(33), 7, undefined].map((text) => isHarnessID(text)),
    ).toStrictEqual([false, false, false, false, false, false, false]);
  });

  it('[HCT-02] a dialog that holds allow, approve or run this command is not safe; a trust dialog is (invalid)', () => {
    expect(isSafeDialog(dialog('trust-folder', 'trust this folder'))).toBe(true);
    expect(isSafeDialog(dialog('allow-all', 'press enter'))).toBe(false);
    expect(isSafeDialog(dialog('ask', 'Approve the edit'))).toBe(false);
    expect(isSafeDialog(dialog('ask', 'run this command now'))).toBe(false);
  });

  it('[HCT-03] the denied lists are joined in order without duplicates, and no list gives the empty value (valid)', () => {
    expect(
      deniedOf([
        { names: ['A', 'B'], prefixes: ['P_'] },
        { names: ['B', 'C'], prefixes: ['P_', 'Q_'] },
      ]),
    ).toStrictEqual({ names: ['A', 'B', 'C'], prefixes: ['P_', 'Q_'] });
    expect(deniedOf([])).toBe(NO_DENIED);
    expect(deniedOf([NO_DENIED, NO_DENIED])).toBe(NO_DENIED);
  });

  it('[HCT-04] a key variable is named with the ids of the plugins that list it, sorted by name; blank and unset values are not named (exceptional)', () => {
    const plugins = [fakeHarness('claude'), fakeHarness('codex'), fakeHarness('grok')];
    expect(
      keyVariablesSet(plugins, {
        XAI_API_KEY: 'x',
        GROK_API_KEY: '  ',
        OPENAI_API_KEY: 'y',
        ANTHROPIC_API_KEY: 'z',
      }),
    ).toStrictEqual([
      { name: 'ANTHROPIC_API_KEY', harnesses: ['claude'] },
      { name: 'OPENAI_API_KEY', harnesses: ['codex'] },
      { name: 'XAI_API_KEY', harnesses: ['grok'] },
    ]);
    expect(keyVariablesSet(plugins, {})).toStrictEqual([]);
  });

  it('[HCT-05] a copy of a global or sticky pattern has no g or y flag and tests the same text every time (valid)', () => {
    const copy = freshOf(/trust/giu);
    expect(copy.flags).toBe('iu');
    expect([copy.test('trust'), copy.test('trust')]).toStrictEqual([true, true]);
  });
});
