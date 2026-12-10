import { afterAll, describe, expect, it } from '@rstest/core';
import { checkDepNames, DEP_NAMES_RULE } from '../src/check/dep-names.ts';
import {
  cleanupProjects,
  makeProject,
  projectInfo,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';

const TSCONFIG = JSON.stringify({
  compilerOptions: {
    target: 'es2023',
    module: 'nodenext',
    moduleResolution: 'nodenext',
    types: [],
    strict: true,
    noEmit: true,
    allowImportingTsExtensions: true,
    skipLibCheck: true,
  },
  include: ['**/*.ts'],
  exclude: ['node_modules'],
});

const PACKAGE = JSON.stringify({ name: 'fixture' });

function opWith(name: string, dep: string): string {
  return [
    "import { op } from '@better-effect/core';",
    `export const ${name} = op<{ deps: { db: ${dep} } }>()(async function ${name}() { return 1; });`,
    '',
  ].join('\n');
}

afterAll(cleanupProjects);

describe('dep-name check finding id (DL-95)', () => {
  it('[DN-01] the finding id constant is the new id', () => {
    expect(DEP_NAMES_RULE).toBe('@better-effect/no-conflicting-dep-names');
  });

  it(
    '[DN-02] a conflict still gives one finding under the new id',
    async () => {
      const dir = await makeProject({
        'tsconfig.json': TSCONFIG,
        'package.json': PACKAGE,
        'src/a.ts': opWith('a', '{ query(sql: string): number }'),
        'src/b.ts': opWith('b', '{ find(id: string): string }'),
      });
      const found = await checkDepNames(await projectInfo(dir), realPorts);
      expect(found).toHaveLength(1);
      expect(found[0]?.rule).toBe('@better-effect/no-conflicting-dep-names');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
