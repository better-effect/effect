import type { LintHost } from '../catalogue/row-types.ts';

export const TYPESCRIPT_ESLINT_PREFIX = '@typescript-eslint/';
const OXLINT_TYPESCRIPT_PREFIX = 'typescript/';

export function borrowedRuleId(
  host: LintHost,
  row: { readonly id: string; readonly ids?: Readonly<Partial<Record<LintHost, string>>> },
): string {
  const spelled = row.ids?.[host];
  if (spelled !== undefined) return spelled;
  if (host !== 'oxlint') return row.id;
  return row.id.replace(TYPESCRIPT_ESLINT_PREFIX, OXLINT_TYPESCRIPT_PREFIX);
}
