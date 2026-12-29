import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from '@rstest/core';

const root = path.resolve(import.meta.dirname, '../../../..');
const names = [
  'sync-wire.typetest.ts',
  'sync-wire.examples.ts',
  'stream.examples.ts',
  'recipe-sql.examples.ts',
];
const flags = [
  '--pretty',
  'false',
  '--ignoreConfig',
  '--noEmit',
  '--strict',
  '--erasableSyntaxOnly',
  '--target',
  'es2024',
  '--module',
  'nodenext',
  '--moduleResolution',
  'nodenext',
  '--lib',
  'es2024,esnext.disposable,dom',
];
for (const [i, name] of names.entries()) {
  it(`[SSP-0${i + 1}] compile ${name}`, { timeout: 125000 }, () => {
    const run = spawnSync(
      path.join(root, 'node_modules/.bin/tsc'),
      [...flags, 'docs/specs/api-sources/' + name],
      { cwd: root, encoding: 'utf8', timeout: 120000 },
    );
    const output = (run.stdout + run.stderr).trim();
    const lines = output.split('\n').filter((line) => line !== '' && !line.includes('TS2307'));
    const marks = lines
      .map((line) => line.match(/([\w.-]+\(\d+),\d+\): error (TS\d+)/u))
      .map((m) => (m ? `${m[1]}) ${m[2]}` : ''));
    console.log(
      name,
      run.status,
      'errors other than TS2307:',
      lines.length,
      marks.filter(Boolean).join('; '),
    );
    expect(run.error).toBeUndefined();
    expect(run.status).toBe(0);
  });
}

it('[SSP-05] count distinct sync ids and type exports', () => {
  const spec = readFileSync(path.join(root, 'docs/specs/api-spec-all.md'), 'utf8');
  function ids(start: string, end: string) {
    const from = spec.indexOf(start);
    const to = spec.indexOf(end, from + start.length);
    expect(from >= 0 && to > from).toBe(true);
    const body = spec.slice(from, to);
    return new Set(
      [...body.matchAll(/(B-[\w]+-core\w+-)(\d+|\{[\d, ]+\})/gu)].flatMap((m) =>
        (m[2].match(/\d+/gu) ?? []).map((n) => m[1] + n),
      ),
    );
  }
  const counts = [
    ids('- **S-sync-01**', '- **S-sync-12**').size,
    ids('- **S-sync-12**', '- **S-sync-21**').size,
    ids('- **S-sync-21**', '- **S-sync-27**').size,
    ids(
      '### Not covered (why)\n\n| Statements | Why |\n|---|---|\n| B-Pool-coreconc02-',
      '### Statements re-based in the behaviour passes',
    ).size,
  ];
  expect(counts).toStrictEqual([53, 34, 50, 44]);
  const source = readFileSync(path.join(root, 'docs/specs/api-sources/sync.d.ts'), 'utf8');
  const types = [...source.matchAll(/^export (?:type|interface) (\w+)/gmu)].map((m) => m[1]);
  expect([types.length, types.filter((t) => t.endsWith('Options')).length]).toStrictEqual([21, 9]);
});
