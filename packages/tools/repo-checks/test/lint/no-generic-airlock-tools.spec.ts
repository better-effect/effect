import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { runRuleCases } from '../../../../lint/test/harness.ts';
import type { ValidCase } from '../../../../lint/test/harness.ts';
import { noGenericAirlockRule } from '../../../../lint/src/rules/no-generic-airlock.ts';
import { REPOSITORY_ROOT } from '../../src/index.ts';

const BORDER = 'src/airlocks';
const FOLDER = path.join(REPOSITORY_ROOT, 'tools/scripts/airlocks');

function caseTitle(name: string): string {
  const marked = name === 'vocabulary-io.ts' ? '' : ' [regression]';
  return `[NGA-02]${marked} ${name} of the tools has no generic door`;
}

const valid: readonly ValidCase[] = readdirSync(FOLDER)
  .toSorted()
  .map((name) => ({
    name: caseTitle(name),
    filename: `${BORDER}/${name}`,
    code: readFileSync(path.join(FOLDER, name), 'utf8'),
    options: [{ airlockDirs: [BORDER] }],
  }));

runRuleCases(
  'no-generic-airlock',
  noGenericAirlockRule,
  { valid, invalid: [] },
  { hosts: ['eslint', 'oxlint'] },
);
