/*
# Feature: DL-85 drop our `no-empty-catch`, borrow core `no-empty` (packages/lint)

Task T-1527 (session 4, RED). Decision DL-85: general lint is borrowed, not reinvented. An empty `catch` block is a general JavaScript concern, so the plugin stops shipping its own rule. The core rule `no-empty` (ESLint and oxlint both ship it; option `allowEmptyCatch: false`) is configured instead, and carries our fix note. The old rule name stays registered as a deprecated alias, so a config that still names `@better-effect/no-empty-catch` keeps loading and tells the user what to do.

Representation (follows the existing borrowed rows `no-floating-promises`, `no-misused-promises`, `no-namespace`):
- catalogue: the enforce row `no-empty-catch` is gone; a borrowed row `no-empty` is added (kind borrowed, status built, severity error, needs syntax, fix none, engine L1, letter R) with `renamedFrom: 'no-empty-catch'` and one message `found` (what + how = our fix note).
- presets.ts: `borrowed.recommended` gets the entry `no-empty` (level error, options `[{ allowEmptyCatch: false }]`, a note). It is a core rule, so the id has no `@typescript-eslint/` prefix. Core borrowed entries that need no extra plugin are written into the generated flat configs (recommended, strict, migrate-from-effect, internal) and the oxlint JSON presets next to the plugin rows, with their options (review fix, DL-85: "configure core `no-empty`"). `presets` itself holds plugin rows only.
- the old name is a removed rule: `RULE_REMOVALS` (next to `RULE_ALIASES`) maps `no-empty-catch` to `no-empty`; `kit/removed-rule.ts` builds the deprecated stand-in, registered in `plugin.rules` by the same loop as the renamed aliases (`meta.deprecated: true`, `meta.replacedBy: ['no-empty']`). It is not in `rules`, and in no generated preset.

Background:
  Given the plugin `@better-effect/eslint-plugin-yagni-effect` (prefix `@better-effect/` until PT-01)

Scenario: the enforce row is gone and a borrowed row takes its place
  Given the catalogue
  Then there is no row with id `no-empty-catch`
  And a row `no-empty` exists with kind borrowed, status built, severity error, needs syntax, fix none, engine L1
  And its `renamedFrom` is `no-empty-catch`

Scenario: the fix note is ours, not the core rule's text
  Given the row `no-empty`
  Then its single message `found` has a non-empty what that mentions the `catch` block
  And its how names `recover` keyed by error `name`, and says to rethrow as the other way out
  And the what does not end with a full stop (catalogue convention)

Scenario: the third-party rule is configured in the recommended borrowed list
  Given `borrowed.recommended`
  Then it holds the id `no-empty` at level error with options `[{ allowEmptyCatch: false }]`
  And its note is non-empty and mentions `recover`
  And `borrowed.repo` and `borrowed.typed` do not hold it

Scenario: no generated preset names the old rule or the borrowed one
  Given the presets recommended, strict, migrate-from-effect, typed and internal
  Then none has the key `@better-effect/no-empty-catch` and none has `@better-effect/no-empty`
  (a borrowed row is config-only and never gets a plugin key; an alias is not a preset member)

Scenario: the core rule is active in the generated configs
  Given the flat configs recommended, strict, migrate-from-effect and the repo config internal, and the oxlint JSON presets recommended and migrate-from-effect
  Then each holds the key `no-empty` with `['error', { allowEmptyCatch: false }]`, and the typed flat config does not
  And the shipped oxlint preset files `presets/oxlint/recommended.json` and `presets/oxlint/migrate-from-effect.json` do not name `@better-effect/no-empty-catch`

Scenario: the old rule name is a deprecated stand-in that is still registered
  Given `plugin.rules['no-empty-catch']` and `RULE_REMOVALS`
  Then it exists, and `meta.deprecated` is true and `meta.replacedBy` is `['no-empty']`
  And `meta.docs.description` says it was removed in favour of the core rule `no-empty`

Scenario: a config that still names the alias gets one warning per file
  Given a file with no `catch` at all
  Then the alias reports exactly one `removed` message
  Given a file with two empty `catch` blocks
  Then the alias reports exactly one `removed` message (it does not judge the blocks; the core rule does)
  And the message text names `no-empty-catch` as removed and `no-empty` as the replacement, and `allowEmptyCatch`
  (the report sits on the first statement of the file, or on the program when the file is empty; the harness pins only the message id)

Scenario: exceptional: an empty file is warned too
  Given an empty source text
  Then the alias still reports one `removed` message

Scenario: the alias takes no options
  Given a config `['@better-effect/no-empty-catch', 'warn', { allowMarker: 'x' }]`
  Then the rule schema rejects the options object (the old `allowMarker` option is gone)

Notes for GREEN and the user (not scenarios):
- Core `no-empty` treats a `catch {}` that holds a comment as non-empty, so the old marker `// intentional: why` is no longer needed; any comment inside the block is enough. This is a behaviour change from the old rule (where a bare comment still counted as empty). Recorded as a pending question for the user, safest default: accept the core behaviour.
- The old `rethrow` suggestion disappears with the rule. Core `no-empty` offers none; the fix note says to rethrow or to convert with `recover`.

Unit tests are generated from this BDD description.
*/

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { CATALOGUE, rowOf } from '../src/catalogue.ts';
import { RULE_REMOVALS } from '../src/kit/rule-aliases.ts';
import {
  borrowed,
  configs,
  plugin,
  presets,
  renderOxlintPreset,
  repoConfigs,
} from '../src/presets.ts';
import { isRecord } from '../src/kit/ast.ts';
import { runRuleCases } from './harness.ts';
import type { InvalidCase } from './harness.ts';
import { report } from './support/cases.ts';
import { acceptsOptions } from './support/options.ts';

const PRESET_KEYS = ['recommended', 'strict', 'migrate-from-effect', 'typed', 'internal'] as const;
/** Rule map of the rendered oxlint preset text. */
function oxlintRulesOf(
  name: 'recommended' | 'migrate-from-effect',
): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(renderOxlintPreset(name));
  const rulesOf = isRecord(parsed) ? parsed['rules'] : undefined;
  return isRecord(rulesOf) ? rulesOf : {};
}

const ALIAS = plugin.rules['no-empty-catch'];

describe('DL-85 catalogue', () => {
  // @DL-85
  it('[DL-85] the enforce row no-empty-catch is gone and a borrowed row no-empty replaces it', () => {
    expect(CATALOGUE.some((row) => row.id === 'no-empty-catch')).toBe(false);
    const row = rowOf('no-empty');
    expect(row?.kind).toBe('borrowed');
    expect(row?.status).toBe('built');
    expect(row?.severity).toBe('error');
    expect(row?.needs).toBe('syntax');
    expect(row?.fix).toBe('none');
    expect(row?.engine).toBe('L1');
    expect(row?.renamedFrom).toBe('no-empty-catch');
  });

  // @DL-85
  it('[DL-85] the fix note is ours: a what about the catch block and a how naming recover by name and rethrow', () => {
    const found = rowOf('no-empty')?.messages['found'];
    expect(Object.keys(rowOf('no-empty')?.messages ?? {})).toEqual(['found']);
    expect(found?.what).toContain('`catch`');
    expect(found?.what.trimEnd().endsWith('.')).toBe(false);
    expect(found?.fix).toContain('`recover`');
    expect(found?.fix).toContain('`name`');
    expect(found?.fix).toMatch(/rethrow/i);
  });
});

describe('DL-85 borrowed list', () => {
  // @DL-85
  it('[DL-85] borrowed.recommended holds core no-empty at error with allowEmptyCatch false and a note', () => {
    const entry = borrowed.recommended.find((rule) => rule.id === 'no-empty');
    expect(entry?.level).toBe('error');
    expect(entry?.options).toEqual([{ allowEmptyCatch: false }]);
    expect(entry?.note).toContain('`recover`');
    expect(borrowed.repo.some((rule) => rule.id === 'no-empty')).toBe(false);
    expect(borrowed.typed.some((rule) => rule.id === 'no-empty')).toBe(false);
  });
});

describe('DL-85 presets', () => {
  // @DL-85
  it('[DL-85] no generated preset names the old rule or the borrowed one', () => {
    for (const name of PRESET_KEYS) {
      expect(Object.keys(presets[name]), name).not.toContain('@better-effect/no-empty-catch');
      expect(Object.keys(presets[name]), name).not.toContain('@better-effect/no-empty');
    }
  });

  // @DL-85
  it('[DL-85] the flat configs and the oxlint presets switch the core rule on', () => {
    const expected = ['error', { allowEmptyCatch: false }];
    for (const name of ['recommended', 'strict', 'migrate-from-effect'] as const) {
      expect(configs[name][0]?.rules['no-empty'], name).toEqual(expected);
    }
    for (const name of ['recommended', 'migrate-from-effect'] as const) {
      expect(oxlintRulesOf(name)['no-empty'], name).toEqual(expected);
    }
    expect(repoConfigs.internal[0]?.rules['no-empty']).toEqual(expected);
    expect(configs.typed[0]?.rules['no-empty']).toBeUndefined();
  });

  // @DL-85
  it('[DL-85] the shipped oxlint preset files do not name the old rule', () => {
    for (const file of ['recommended.json', 'migrate-from-effect.json']) {
      const text = readFileSync(
        path.join(import.meta.dirname, '..', 'presets', 'oxlint', file),
        'utf8',
      );
      expect(text, file).not.toContain('no-empty-catch');
    }
  });
});

describe('DL-85 alias', () => {
  // @DL-85
  it('[DL-85] the old name is a registered deprecated alias of no-empty', () => {
    expect(ALIAS).toBeDefined();
    const meta: Readonly<Record<string, unknown>> = { ...ALIAS?.meta };
    expect(meta['deprecated']).toBe(true);
    expect(meta['replacedBy']).toEqual(['no-empty']);
    expect(ALIAS?.meta?.docs?.description).toContain('no-empty');
    expect(ALIAS?.meta?.docs?.description).toMatch(/removed/i);
    expect(RULE_REMOVALS['no-empty-catch']?.replacement).toBe('no-empty');
  });

  // @DL-85
  it('[DL-85] the message names the removed rule, the replacement and allowEmptyCatch', () => {
    const text = ALIAS?.meta?.messages?.['removed'] ?? '';
    expect(text).toContain('no-empty-catch');
    expect(text).toContain('no-empty');
    expect(text).toContain('allowEmptyCatch');
  });

  // @DL-85
  it('[DL-85] exceptional: the alias takes no options (allowMarker is gone)', () => {
    expect(ALIAS).toBeDefined();
    if (ALIAS === undefined) return;
    expect(acceptsOptions('no-empty-catch', ALIAS, [])).toBe(true);
    expect(acceptsOptions('no-empty-catch', ALIAS, [{ allowMarker: 'x' }])).toBe(false);
  });
});

const once = [report('removed')];
const invalid: InvalidCase[] = [
  {
    name: 'a file with no catch is warned once',
    code: 'export const a = 1;',
    errors: once,
  },
  {
    name: 'two empty catch blocks give one message, not two',
    code: 'try { f(); } catch {}\ntry { g(); } catch (e) {}',
    errors: once,
  },
  { name: 'exceptional: an empty file is warned too', code: '', errors: once },
];

if (ALIAS !== undefined) {
  runRuleCases(
    'no-empty-catch (alias)',
    ALIAS,
    { valid: [], invalid },
    { hosts: ['eslint', 'oxlint'] },
  );
}
