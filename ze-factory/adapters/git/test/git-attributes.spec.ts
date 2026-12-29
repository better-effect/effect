import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import type { GitPort } from '@better-effect/zf-ports';
import { gitPort } from '../src/index.ts';
import { LAB_TEST_MS, commit, dropLab, makeLab, realExec, repo } from './support/real-git.ts';
import type { Lab } from './support/real-git.ts';

const DECLARED = 'packages/a/etc/a.api.md';
const OTHER = 'packages/a/etc/b.api.md';
const RULES = `${DECLARED} linguist-generated=true generator=api-report gate=api-check\n`;

interface Desk {
  readonly main: string;
  readonly port: GitPort;
  readonly source: string;
}

function build(lab: Lab): Desk {
  const main = repo(lab, 'main');
  const source = commit(lab, main, '.gitattributes', RULES, 'attributes');
  const later = `${OTHER} linguist-generated=true generator=api-report gate=api-check\n`;
  commit(lab, main, '.gitattributes', later, 'other attributes');
  writeFileSync(path.join(main, '.gitattributes'), '');
  return {
    main,
    source,
    port: gitPort({ mainClone: main, exec: realExec(lab.env), env: lab.env }),
  };
}

async function fieldsOf(desk: Desk, names?: readonly string[]): Promise<readonly string[]> {
  const read = await run(
    desk.port.checkAttributes(desk.main, [DECLARED, OTHER], desk.source, names),
  );
  return read.kind === 'ok' ? read.value.split('\0').filter((part) => part !== '') : [read.kind];
}

function rows(file: string, values: readonly (readonly [string, string])[]): readonly string[] {
  return values.flatMap(([name, value]) => [file, name, value]);
}

describe('the attributes that git reads at a source commit', () => {
  let lab: Lab;
  beforeEach(() => {
    lab = makeLab();
  });
  afterEach(() => {
    dropLab(lab);
  });

  it(
    '[GNA-01] the named attributes of a declared and of an undeclared path come from the source commit (valid)',
    async () => {
      const desk = build(lab);
      expect(await fieldsOf(desk, ['linguist-generated', 'generator', 'gate'])).toStrictEqual([
        ...rows(DECLARED, [
          ['linguist-generated', 'true'],
          ['generator', 'api-report'],
          ['gate', 'api-check'],
        ]),
        ...rows(OTHER, [
          ['linguist-generated', 'unspecified'],
          ['generator', 'unspecified'],
          ['gate', 'unspecified'],
        ]),
      ]);
    },
    LAB_TEST_MS,
  );

  it(
    '[GNA-02] [regression] with no names the port asks for the attributes that convert bytes only (valid)',
    async () => {
      const desk = build(lab);
      const unset: readonly (readonly [string, string])[] = [
        ['filter', 'unspecified'],
        ['ident', 'unspecified'],
        ['working-tree-encoding', 'unspecified'],
        ['eol', 'unspecified'],
        ['text', 'unspecified'],
      ];
      expect(await fieldsOf(desk)).toStrictEqual([...rows(DECLARED, unset), ...rows(OTHER, unset)]);
    },
    LAB_TEST_MS,
  );
});
