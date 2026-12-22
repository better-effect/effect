import { describe, expect, it } from '@rstest/core';
import { deniedOf, freshOf, keyVariablesSet } from '../src/contract.ts';
import type { Dialog } from '../src/contract.ts';
import { dialogsCase } from '../src/testkit/cases.ts';
import { fakeHarness } from '../src/testkit/fake.ts';
import { NO_DENIED, isHarnessID } from '@better-effect/zf-model';

function dialog(name: string, source: string): Dialog {
  return {
    name,
    patterns: [new RegExp(source, 'iu')],
    when: 'start',
    step: 'Do the one-time step by hand.',
  };
}

describe('harness contract: unit tests generated from this BDD description: Given the helpers of the harness contract, When an id, a dialog, a list of denied names and a list of key variables are checked, Then an open slug is an id and other text is not (HCT-01), a start screen with a key or a blank person step fails kit case 8 (HCT-02), the denied lists are joined without duplicates (HCT-03), the key variables are named by plugin in sorted order and blank values are not named (HCT-04), and a global pattern is copied without its sticky flags (HCT-05)', () => {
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

  it('[HCT-02] a start screen with a person step passes kit case 8; one with a key or a blank step does not (invalid)', () => {
    const withDialogs = (...list: readonly Dialog[]) => fakeHarness('claude', { dialogs: list });
    expect(dialogsCase(withDialogs(dialog('trust-folder', 'trust this folder')))).toBeUndefined();
    const keyed = { ...dialog('trust-folder', 'trust'), keys: ['enter'] };
    expect(dialogsCase(withDialogs(keyed))).toBe(
      'the start screen trust-folder holds the key keys',
    );
    const blank = { ...dialog('ask', 'x'), step: '  ' };
    expect(dialogsCase(withDialogs(blank))).toBe('the start screen ask names no person step');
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
