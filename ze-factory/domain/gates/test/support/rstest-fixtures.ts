import { readFileSync } from 'node:fs';

export type RstestFixture =
  | 'fail-and-pass-in-one-run.md'
  | 'two-files-61-tests-list-cut.md'
  | 'fail-and-no-match.md'
  | 'one-file-pass.md'
  | 'no-file-matched.md'
  | 'pass-and-no-match.md'
  | 'plain-reporter-pass'
  | 'plain-reporter-fail'
  | 'red-2170-trimmed.md';

export function rstestFixture(name: RstestFixture): string {
  return readFileSync(new URL(`../fixtures/rstest/${name}.log`, import.meta.url), 'utf8');
}
