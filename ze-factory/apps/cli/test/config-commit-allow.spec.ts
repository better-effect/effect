import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { commitAllowIn } from '../src/cli-config-commit-allow.ts';
import { decodeConfig } from '../src/cli-config.ts';

const CI = '.github/workflows/ci.yml';
const GOOD = { issue: 384, path: CI, addsOnly: ['      - name: x', '', '        run: y'] };
const PATH_WHY = '(only one file .github/workflows/<name>.yml or .yaml can be named)';

function decoded(patch: Readonly<Record<string, unknown>>) {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.commitAllow : found.error.message;
}

function refused(names: string): string {
  return `the config file has no valid ${names}`;
}

describe('config key commitAllow: unit tests generated from this BDD description: Given the text of a config file with or without the key commitAllow, When the start decodes the config, Then the entries come back as written (CAC-01), no key and an empty list allow nothing (CAC-02), an entry for any path that is no file of .github/workflows/ stops the start with the reason (CAC-03), a wrong issue, wrong lines, an unknown key, a second entry for one file and a wrong form are named (CAC-04, CAC-05, CAC-06), and the file of the repository holds one entry for issue 384 with its two lines (CAC-07)', () => {
  it('[CAC-01] an entry with lines and an entry with none are kept as written (valid)', () => {
    const list = [GOOD, { issue: 7, path: '.github/workflows/b.yaml' }];
    expect(decoded({ commitAllow: list })).toStrictEqual(list);
  });

  it('[CAC-02] no key leaves the list out, and an empty list stays empty (valid)', () => {
    expect(decoded({})).toBeUndefined();
    expect(decoded({ commitAllow: [] })).toStrictEqual([]);
    expect(commitAllowIn('text', [])).toStrictEqual({});
  });

  it('[CAC-03] a guarded path, a path outside the workflows, a dot segment, a glob and a control character stop the start (invalid)', () => {
    for (const bad of [
      '.git/config',
      '.env',
      '.husky/x',
      'node_modules/x.yml',
      '.github/CODEOWNERS',
      '.github/workflows/',
      '.github/workflows/*.yml',
      '.github/workflows/../../.git/config',
      `${CI}\u0000`,
      'src/a.ts',
      3,
    ]) {
      expect(decoded({ commitAllow: [{ issue: 384, path: bad }] })).toBe(
        refused(`commitAllow.0.path ${PATH_WHY}`),
      );
    }
  });

  it('[CAC-04] a wrong issue and wrong lines are named (invalid)', () => {
    for (const issue of [0, -1, 1.5, '384', null, 2 ** 60]) {
      expect(decoded({ commitAllow: [{ issue, path: CI }] })).toBe(refused('commitAllow.0.issue'));
    }
    for (const addsOnly of [[], [''], ['a\nb'], ['a\rb'], [3], 'a', null]) {
      expect(decoded({ commitAllow: [{ ...GOOD, addsOnly }] })).toBe(
        refused('commitAllow.0.addsOnly'),
      );
    }
  });

  it('[CAC-05] a misspelled key does not open the whole file, and a second entry for one file is refused (invalid)', () => {
    expect(decoded({ commitAllow: [{ issue: 384, path: CI, addOnly: ['x'] }] })).toBe(
      refused('commitAllow.0.addOnly (an unknown key)'),
    );
    expect(decoded({ commitAllow: [GOOD, { issue: 384, path: CI }] })).toBe(
      refused('commitAllow.1 (a second entry for the same issue and path)'),
    );
  });

  it('[CAC-06] a value that is no list and an entry that is no object are named (exceptional)', () => {
    for (const value of [3, null, 'x', { 0: GOOD }]) {
      expect(decoded({ commitAllow: value })).toBe(refused('commitAllow'));
    }
    expect(decoded({ commitAllow: [GOOD, null] })).toBe(refused('commitAllow.1'));
  });

  it('[CAC-07] the file of the repository allows one file for issue 384, with two lines (valid)', () => {
    const file = path.join(import.meta.dirname, '../../../config/ze-factory.json');
    expect(commitAllowIn(JSON.parse(readFileSync(file, 'utf8')), [])).toStrictEqual({
      commitAllow: [
        {
          issue: 384,
          path: CI,
          addsOnly: [
            '      - name: DocsCI (pnpm nx run-many -t docs-ci -p tools)',
            '        run: pnpm nx run-many -t docs-ci -p tools --output-style=static',
          ],
        },
      ],
    });
  });
});
