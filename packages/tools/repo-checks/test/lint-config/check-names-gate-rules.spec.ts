import { execFileSync } from 'node:child_process';
import { expect, it } from '@rstest/core';
import { effectiveRules, rulesFromBlocks } from '../../../../lint/test/support/effective-rules.ts';
import { REPO_ROOT, repoGateBlocks } from './repo-scopes.ts';

const SAMPLE = 'tools/scripts/frozen-diff.ts';
const TIMEOUT_MS = 120_000;
const SCRIPT = `
import { lintedRules } from './packages/cli/src/check/lint.ts';
import { rulesNotRunLines } from './packages/cli/src/check/rules-not-run.ts';
import { nodeExec, nodeFs, nodeGit } from './packages/cli/src/node-host.ts';
import { run } from './packages/core/src/index.ts';
const ports = { exec: nodeExec, fs: nodeFs, git: nodeGit };
const named = await run(rulesNotRunLines(process.cwd(), ports, ['${SAMPLE}'], ['strict']));
const report = named.value.find((line) => line.startsWith('rules of '));
const ids = report.slice(report.indexOf('): ') + 3).split(', ');
console.log(JSON.stringify([...(await lintedRules(['strict'])), ...ids]));
`;

const eslintIdOf = (id: string): string =>
  id.replace(/^typescript\//, '@typescript-eslint/').replace(/^eslint\//, '');

it(
  '[CGR-01] check runs or names each gate rule of a tools script',
  async () => {
    const printed = execFileSync(
      process.execPath,
      ['--conditions=@better-effect/source', '--input-type=module', '-e', SCRIPT],
      { cwd: REPO_ROOT, encoding: 'utf8' },
    );
    const covered: unknown = JSON.parse(printed);
    const gate = [
      ...Object.keys(await effectiveRules('eslint', SAMPLE)),
      ...Object.keys(await effectiveRules('oxlint', SAMPLE)),
      ...Object.keys(rulesFromBlocks(repoGateBlocks('eslint', 'changed', []), SAMPLE)),
      ...Object.keys(rulesFromBlocks(repoGateBlocks('oxlint', 'changed', []), SAMPLE)),
    ].map(eslintIdOf);
    expect(gate).toContain('@typescript-eslint/promise-function-async');
    expect(covered).toStrictEqual(expect.arrayContaining(gate));
  },
  TIMEOUT_MS,
);
