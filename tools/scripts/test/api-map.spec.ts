import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import type { ExportInfo } from '../api-map.ts';
import {
  buildReport,
  discoverEntries,
  generate,
  listExports,
  main,
  parseTracking,
  resolveMainEntry,
} from '../api-map.ts';
import { messageOf, valueOf } from '@better-effect/tools-test-support/api-map-results';
import { useConsoleCapture } from '@better-effect/tools-test-support/console';

let root = '';
const capture = useConsoleCapture();
const write = (file: string, content: string): string => {
  const full = path.join(root, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, content);
  return full;
};
const SPECS = 'docs/specs/api-sources';

function workspace(tracking?: string): void {
  write(
    `${SPECS}/alpha.d.ts`,
    'export declare function run(): void;\nexport type Mode = "a";\nexport declare const gone: number;\n',
  );
  write(`${SPECS}/beta.d.ts`, 'export interface Cfg {}\n');
  write(
    'packages/alpha/package.json',
    JSON.stringify({ name: '@x/alpha', exports: { '.': './src/index.ts' } }),
  );
  write(
    'packages/alpha/src/index.ts',
    'export function run(): void {}\nexport const Mode = 1;\nexport const added = 2;\n',
  );
  write('packages/other/package.json', JSON.stringify({ name: '@x/other', exports: {} }));
  if (tracking !== undefined) {
    write('docs/api-map/tracking.json', tracking);
  }
}
const beta = { key: 'beta', spec: 'beta.d.ts' };
const map = [{ key: 'alpha', spec: 'alpha.d.ts', pkg: '@x/alpha', subpath: '.' }, beta];

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'api-map-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('listExports', () => {
  it('[AM-01] lists names, kinds and lines', () => {
    const file = write(
      'a.ts',
      'export function f(): void {}\nexport const c = 1;\nexport class K {}\nexport interface I {}\nexport type T = string;\n',
    );
    const found = valueOf(listExports([file], root)).get(file) ?? [];
    expect(found.map((e) => [e.name, e.kinds.join('+'), e.line])).toStrictEqual([
      ['f', 'function', 1],
      ['c', 'const', 2],
      ['K', 'class', 3],
      ['I', 'interface', 4],
      ['T', 'type', 5],
    ]);
  });

  it('[AM-02] resolves named and type-only re-exports to the original declaration', () => {
    write('impl.ts', 'export const value = 1;\nexport interface Shape {}\n');
    const index = write(
      'index.ts',
      "export { value } from './impl.ts';\nexport type { Shape } from './impl.ts';\n",
    );
    const found = valueOf(listExports([index], root)).get(index) ?? [];
    expect(found.map((e) => [e.name, e.kinds.join('+'), e.file])).toStrictEqual([
      ['value', 'const', 'impl.ts'],
      ['Shape', 'interface', 'impl.ts'],
    ]);
  });

  it('[AM-02] a file with no exports lists nothing', () => {
    const file = write('empty.d.ts', 'export {};\n');
    expect(valueOf(listExports([file], root)).get(file)).toStrictEqual([]);
  });

  it('[AM-10] a file the program cannot read is an error', () => {
    expect(messageOf(listExports([path.join(root, 'nope.ts')], root))).toContain(
      'cannot read nope.ts',
    );
  });
});

describe('buildReport', () => {
  const info = (name: string, kind: 'type' | 'const'): ExportInfo => ({
    name,
    kinds: [kind],
    file: 'x.ts',
    line: 1,
  });
  const spec = { key: 'k', spec: 'k.d.ts' };

  it('[AM-03][AM-04] classifies rows and orders missing, extra, built', () => {
    const report = buildReport(
      spec,
      [info('a', 'const'), info('b', 'type'), info('c', 'type')],
      [info('c', 'const'), info('a', 'const'), info('z', 'const')],
      {},
    );
    expect(report.rows.map((r) => `${r.status}:${r.name}`)).toStrictEqual([
      'missing:b',
      'extra:z',
      'built:a',
      'built:c',
    ]);
  });

  it('[AM-07] tracking names without an export are listed sorted', () => {
    const report = buildReport(spec, [info('a', 'const')], [], { k: { a: {}, zz: {}, old: {} } });
    expect(report.unknownTracking).toStrictEqual(['old', 'zz']);
  });
});

describe('parseTracking', () => {
  it('[AM-06] empty text and {} are empty', async () => {
    expect(valueOf(await parseTracking(''))).toStrictEqual({});
    expect(valueOf(await parseTracking('{}'))).toStrictEqual({});
  });

  it('[AM-08] rejects malformed input', async () => {
    expect(messageOf(await parseTracking('{'))).toContain('invalid tracking.json: not valid JSON');
    expect(messageOf(await parseTracking('[]'))).toContain('expected an object');
    expect(messageOf(await parseTracking('{"core":1}'))).toContain('"core" must map');
    expect(messageOf(await parseTracking('{"core":{"a":1}}'))).toContain('"core" must map');
  });

  it('[AM-18] an entry whose issues are not numbers is rejected', async () => {
    const texts = [
      '{"core":{"a":{"issues":["x"]}}}',
      '{"core":{"a":{"issues":"7"}}}',
      '{"core":{"a":{"notes":3}}}',
    ];
    for (const text of texts) {
      expect(messageOf(await parseTracking(text))).toContain('"core" must map');
    }
  });

  it('[AM-19] a decision without a url is rejected and one with offset and line is accepted', async () => {
    expect(messageOf(await parseTracking('{"core":{"a":{"decisions":[{"id":"D1"}]}}}'))).toContain(
      '"core" must map',
    );
    expect(messageOf(await parseTracking('{"core":{"a":{"decisions":[{"url":"u"}]}}}'))).toContain(
      '"core" must map',
    );
    const decision = { id: 'D1', url: 'https://example.test/d1', offset: 3, line: 4 };
    const text = JSON.stringify({ core: { a: { decisions: [decision] } } });
    expect(valueOf(await parseTracking(text))).toStrictEqual({
      core: { a: { decisions: [decision] } },
    });
  });

  it('[AM-21] a decisions value that is not a list is rejected', async () => {
    const texts = [
      '{"core":{"a":{"decisions":"D1"}}}',
      '{"core":{"a":{"decisions":{"id":"D1","url":"u"}}}}',
      '{"core":{"a":{"decisions":["D1"]}}}',
    ];
    for (const text of texts) {
      expect(messageOf(await parseTracking(text))).toContain(
        'invalid tracking.json: "core" must map export names to tracking entries',
      );
    }
  });

  it('[AM-22] a decision whose offset or line is not a number is rejected', async () => {
    const texts = [
      '{"core":{"a":{"decisions":[{"id":"D1","url":"u","offset":"3"}]}}}',
      '{"core":{"a":{"decisions":[{"id":"D1","url":"u","line":null}]}}}',
      '{"core":{"a":{"decisions":[{"id":"D1","url":"u","offset":3,"line":"4"}]}}}',
    ];
    for (const text of texts) {
      expect(messageOf(await parseTracking(text))).toContain('"core" must map');
    }
  });

  it('[AM-20] [regression] an entry with only notes is accepted', async () => {
    expect(valueOf(await parseTracking('{"core":{"a":{"notes":"n"}}}'))).toStrictEqual({
      core: { a: { notes: 'n' } },
    });
  });
});

describe('resolveMainEntry', () => {
  it('[AM-09] uses the source condition and reports a missing subpath', () => {
    write(
      'p/package.json',
      JSON.stringify({ exports: { '.': { types: './d.ts', '@better-effect/source': './s.ts' } } }),
    );
    expect(resolveMainEntry(path.join(root, 'p'), '.')).toStrictEqual({
      file: path.join(root, 'p/s.ts'),
    });
    expect(resolveMainEntry(path.join(root, 'p'), './shim').absent).toContain('no "./shim" entry');
  });
});

describe('generate', () => {
  it('[AM-03][AM-06] compares the spec with main with no tracking file', async () => {
    workspace();
    const out = valueOf(await generate(root, map));
    const alpha = out.get('alpha.md') ?? '';
    expect(alpha).toContain('Built 2, missing 1, extra 1.');
    expect(alpha.indexOf('| gone |')).toBeLessThan(alpha.indexOf('| added |'));
    expect(alpha).toContain('kind differs: spec type, main const');
    expect(out.get('beta.md')).toContain('Built 0, missing 1, extra 0.');
  });

  it('[AM-12] a package page has one table per kind, with counts, and no empty table', async () => {
    workspace();
    const alpha = valueOf(await generate(root, map)).get('alpha.md') ?? '';
    const heads = [...alpha.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
    expect(heads).toStrictEqual(['Functions', 'Constants', 'Types']);
    expect(alpha).toContain('| [Constants](#constants) | 2 | 0 | 1 | 1 |');
    expect(alpha).toContain('2 exports: built 0, missing 1, extra 1.');
    const constants = alpha.slice(alpha.indexOf('## Constants'), alpha.indexOf('## Types'));
    expect(constants).toContain('| gone |');
    expect(constants).not.toContain('| run |');
    expect(alpha).not.toContain('## Classes');
  });

  it('[AM-12] a spec with no exports has no kind tables (edge)', async () => {
    workspace();
    write(`${SPECS}/beta.d.ts`, 'export {};\n');
    const betaPage = valueOf(await generate(root, map)).get('beta.md') ?? '';
    expect(betaPage).toContain('Built 0, missing 0, extra 0.');
    expect(betaPage).not.toContain('## ');
  });

  it('[AM-09] a spec without a package is listed as a recipe draft', async () => {
    workspace();
    write(`${SPECS}/recipe-x.d.ts`, 'export declare const x: number;\n');
    const readme = valueOf(await generate(root, map)).get('README.md') ?? '';
    expect(readme).toContain('| [beta](beta.md) |  | no package yet | 0 | 1 | 0 |');
    expect(readme).toContain('no package yet (recipe draft, DL-05)');
    expect(readme).toContain('Packages on main without a spec file: `@x/other`.');
  });

  it('[AM-09] a subpath missing from "exports" makes every spec export missing', async () => {
    workspace();
    const entry = { key: 'alpha', spec: 'alpha.d.ts', pkg: '@x/alpha', subpath: './shim' };
    const out = valueOf(await generate(root, [entry, beta]));
    expect(out.get('alpha.md')).toContain('Built 0, missing 3, extra 0.');
    expect(out.get('README.md')).toContain('has no "./shim" entry');
  });

  it('[AM-05] tracking adds issue and decision links, [AM-07] unknown keys are listed', async () => {
    const tracking = JSON.stringify({
      alpha: {
        gone: {
          issues: [239],
          decisions: [
            {
              id: 'DL-110',
              url: 'https://docs.google.com/document/d/abc/edit',
              offset: 1234,
              line: 56,
            },
          ],
          notes: 'a | b',
        },
        renamed: { issues: [1] },
      },
      nokey: { x: {} },
    });
    workspace(tracking);
    const out = valueOf(await generate(root, map));
    const alpha = out.get('alpha.md') ?? '';
    expect(alpha).toContain('[#239](https://github.com/better-effect/effect/issues/239)');
    expect(alpha).toContain(
      '[DL-110](https://docs.google.com/document/d/abc/edit) (offset 1234, line 56)',
    );
    expect(alpha).toContain('a \\| b');
    const readme = out.get('README.md') ?? '';
    expect(readme).toContain('- alpha: renamed');
    expect(readme).toContain('- nokey: no such spec key');
  });

  it('[AM-08] invalid tracking stops the generation', async () => {
    workspace('not json');
    expect(messageOf(await generate(root, map))).toContain('invalid tracking.json');
  });

  it('[AM-10] missing specs folder, unmapped spec and mapped-but-absent spec are errors', async () => {
    expect(messageOf(await generate(root, map))).toContain('docs/specs/api-sources not found');
    workspace();
    write(`${SPECS}/mystery.d.ts`, 'export {};\n');
    expect(messageOf(await generate(root, map))).toContain('unmapped spec file mystery.d.ts');
    rmSync(path.join(root, SPECS, 'mystery.d.ts'));
    expect(
      messageOf(await generate(root, [...map, { key: 'ghost', spec: 'ghost.d.ts' }])),
    ).toContain('ghost.d.ts not found');
    expect(
      valueOf(discoverEntries(['recipe-q.d.ts', 'alpha.d.ts'], map)).map((e) => e.key),
    ).toStrictEqual(['alpha', 'beta', 'recipe-q']);
  });
});

describe('main', () => {
  it('[AM-10][AM-11] exits 2 on an error and generates identical output twice', async () => {
    workspace('{}');
    expect(await main(['--root', root], '/')).toBe(2);
    expect(capture.errors).not.toHaveLength(0);
    const first = [...valueOf(await generate(root, map))];
    expect(first).toStrictEqual([...valueOf(await generate(root, map))]);
  });
});

it('[AM-11] main writes README.md and a file per spec on a complete workspace', async () => {
  for (const name of [
    'core',
    'core-shim',
    'core-types',
    'schedule',
    'cache',
    'wire',
    'test',
    'schema',
    'lint',
    'codemod',
    'config',
    'stream',
    'sync',
    'otel',
  ]) {
    write(`${SPECS}/${name}.d.ts`, 'export {};\n');
  }
  write(
    `${SPECS}/recipe-x.d.ts`,
    [
      'export declare const answer: number;',
      'export declare function read(): string;',
      'export type Mode = "ready";',
      '',
    ].join('\n'),
  );
  expect(await main(['--root', root], '/')).toBe(0);
  const readme = readFileSync(path.join(root, 'docs/api-map/README.md'), 'utf8');
  expect(readme).toContain('# API map');
  expect(readme).toContain('| Spec | Package entry | State | Built | Missing | Draft | Extra |');
  expect(readme).toContain(
    '| [recipe-x](recipe-x.md) |  | no package yet (recipe draft, DL-05) | 0 | 0 | 3 | 0 |',
  );
  expect(readme).toContain(
    '| [core](core.md) | `@better-effect/core` `.` | package @better-effect/core not found in packages/ | 0 | 0 | 0 | 0 |',
  );
  expect(readme).toContain('| **total** | | | 0 | 0 | 3 | 0 |');
  expect(readme).toContain(
    '- draft: a recipe spec with no package; its exports are not counted as missing.',
  );
  expect(readFileSync(path.join(root, 'docs/api-map/core.md'), 'utf8')).toContain(
    'Built 0, missing 0, extra 0.',
  );
});
