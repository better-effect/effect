import type ts from 'typescript';
import { expect, it } from '@rstest/core';
import { runRuleCases } from '../../../../lint/test/harness.ts';
import type { ValidCase } from '../../../../lint/test/harness.ts';
import { transientFlagRule } from '../../../../lint/src/rules/transient-flag.ts';
import { parsed, parsedText } from '../support/source-scan.ts';

const NODE_LOCKS = 'packages/cli/src/airlocks/node.ts';
const GIT_LOCKS = 'packages/tools/io/src/airlocks/git.ts';
const FLAG = 'readonly transient = false;';

const realFiles: ValidCase[] = [NODE_LOCKS, GIT_LOCKS].map((path) => ({
  name: `[TF-20] the real airlocks of ${path} declare their transient flags`,
  code: parsed(path).text,
}));

const flagReport = (source: ts.SourceFile): string =>
  `${source.fileName}: ${String(source.text.match(/readonly transient = false/g)?.length)}`;

const editedReport = (path: string, edit: (text: string) => string): string =>
  flagReport(parsedText(path, edit(parsed(path).text)));

it('[TF-20] each class of a real airlock file holds readonly transient = false once', () => {
  expect(flagReport(parsed(NODE_LOCKS))).toBe(`${NODE_LOCKS}: NodeFsError 1, NodeProcessError 1`);
  expect(flagReport(parsed(GIT_LOCKS))).toBe(`${GIT_LOCKS}: GitError 1`);
});

it('[TF-28] a real airlock file with no flag is reported with its name and a zero for each class', () => {
  const withoutFlags = (text: string): string => text.replaceAll(FLAG, '');
  expect(editedReport(NODE_LOCKS, withoutFlags)).toBe(
    `${NODE_LOCKS}: NodeFsError 0, NodeProcessError 0`,
  );
  expect(editedReport(GIT_LOCKS, withoutFlags)).toBe(`${GIT_LOCKS}: GitError 0`);
});

it('[TF-29] two flags on one class do not stand in for the missing flag of another class', () => {
  const moved = (text: string): string => text.replace(FLAG, '').replace(FLAG, `${FLAG} ${FLAG}`);
  expect(editedReport(NODE_LOCKS, moved)).toBe(`${NODE_LOCKS}: NodeFsError 0, NodeProcessError 2`);
});

runRuleCases(
  'transient-flag',
  transientFlagRule,
  { valid: realFiles, invalid: [] },
  { hosts: ['eslint', 'oxlint'] },
);
