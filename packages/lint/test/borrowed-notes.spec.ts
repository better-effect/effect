import { describe, expect, it } from '@rstest/core';
import { formatFinding } from '../src/catalogue.ts';
import type { Finding } from '../src/catalogue.ts';
import plugin from '../src/lint.plugin.ts';
import type { BorrowedRule } from '../src/presets/borrowed.ts';

const HOST_FINDING: Finding = {
  severity: 'warn',
  rule: 'other/no-process-exit',
  file: 'src/app.ts',
  line: 12,
  col: 3,
  what: 'the host diagnosis of this place',
  fix: 'the host suggestion for this place',
  autofix: false,
};

describe('agent notes for borrowed rules', () => {
  it('[BRN-01] every rule of every borrowed list is formatted with its own note', () => {
    const lists: readonly (readonly BorrowedRule[])[] = Object.values(plugin.borrowed);
    expect(lists).not.toStrictEqual([]);
    for (const list of lists) expect(list).not.toStrictEqual([]);
    const rules = lists.flat();
    for (const rule of rules) expect(rule.note.trim(), rule.id).not.toBe('');
    const lines = rules.map((rule) => formatFinding({ ...HOST_FINDING, rule: rule.id }));
    expect(lines).toStrictEqual(
      rules.map((rule) => `warn ${rule.id} src/app.ts:12:3 ${rule.note}`),
    );
  });

  it('[BRN-02] an autofixable borrowed finding keeps the command after the note', () => {
    const line = formatFinding({
      ...HOST_FINDING,
      severity: 'error',
      rule: '@typescript-eslint/consistent-type-imports',
      line: 7,
      col: 5,
      autofix: true,
    });
    expect(line).toBe(
      'error @typescript-eslint/consistent-type-imports src/app.ts:7:5 A type is imported as a value; use a top-level "import type" statement so the import is erased. | autofix: better-effect check --fix',
    );
  });

  it('[BRN-03][regression] a rule of another plugin with a borrowed rule name keeps the host text', () => {
    expect(formatFinding(HOST_FINDING)).toBe(
      'warn other/no-process-exit src/app.ts:12:3 the host diagnosis of this place | fix: the host suggestion for this place',
    );
  });
});
