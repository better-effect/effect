import { describe, expect, it } from '@rstest/core';
import {
  buildLinks,
  codeSpans,
  identifiersIn,
  leadingName,
  packagesNamed,
} from '../api-map-links.ts';
import { parseBundle } from '../render-export-migration.ts';
import { valueOf } from '@better-effect/tools-test-support/api-map-results';

const module = (id: string, rows: string[]): string =>
  [
    `<!-- file: api/packages/${id}.md -->`,
    `# packages/${id} → better-effect`,
    'Upstream purpose: x',
    'Module disposition: core → x',
    '',
    `## Exports (${String(rows.length)})`,
    '| Export | Kind | Disposition | better-effect equivalent | Note |',
    '|---|---|---|---|---|',
    ...rows,
    '',
    '## Notes and gaps',
    '- none',
    '',
  ].join('\n');

describe('text reading', () => {
  it('[AL-01] reads only the code spans', () => {
    expect(codeSpans('write `a(b)` then `c` and done')).toStrictEqual(['a(b)', 'c']);
    expect(codeSpans('nothing to write')).toStrictEqual([]);
    expect(identifiersIn('nothing to write')).toStrictEqual([]);
  });

  it('[AL-02] skips members and object keys, once per name', () => {
    expect(identifiersIn('`a.map(f)`')).toStrictEqual(['a', 'f']);
    expect(identifiersIn('`{ timeout: 5 }`')).toStrictEqual([]);
    expect(identifiersIn('`fn(timeout, timeout)`')).toStrictEqual(['fn', 'timeout']);
  });

  it('[AL-03] finds the leading name', () => {
    expect(leadingName('`await run(op, deps)`')).toBe('run');
    expect(leadingName('`const x = await settle(sub)`')).toBe('settle');
    expect(leadingName('`new Thing()`')).toBe('Thing');
    expect(leadingName('nothing to write')).toBeUndefined();
    expect(leadingName('`  `')).toBeUndefined();
  });

  it('[AL-04] names the packages, core by default', () => {
    expect(
      packagesNamed('`retry(x)` from `@better-effect/schedule`, `ok` from `@better-effect/core`'),
    ).toStrictEqual(['@better-effect/schedule', '@better-effect/core']);
    expect(packagesNamed('`ok(1)`')).toStrictEqual(['@better-effect/core']);
  });
});

describe('buildLinks', () => {
  const docs = [
    ...valueOf(
      parseBundle(
        'C01.md',
        module('effect/Effect', [
          '| `runSync` | const | `not-needed` | `await run(op, deps)` | |',
          '| `log` | const | `platform` | `const o = await use(run(sub)); console.info(o, mystery)` | |',
          '| `retry` | const | `package` | `retry(op, { times })` from `@better-effect/schedule` | |',
        ]),
      ),
    ),
    ...valueOf(
      parseBundle('C02.md', module('ai/Chat', ['| `send` | const | `core` | `run(chat)` | |'])),
    ),
  ];
  const exportsOf = new Map([
    ['@better-effect/core', new Set(['run', 'op'])],
    ['@better-effect/schedule', new Set(['retry'])],
  ]);

  it('[AL-05] links by package, primary only when leading', () => {
    const links = buildLinks(docs, exportsOf);
    const run = links.get('@better-effect/core')?.get('run') ?? [];
    expect(run.map((r) => [r.label, r.primary])).toStrictEqual([
      ['Effect.runSync', true],
      ['Effect.log', false],
      ['ai/Chat.send', true],
    ]);
    expect(run[0]?.page).toBe('docs/migration/exports/effect/Effect.md#runSync');
    expect(
      links
        .get('@better-effect/schedule')
        ?.get('retry')
        ?.map((r) => r.label),
    ).toStrictEqual(['Effect.retry']);
    expect(links.get('@better-effect/core')?.get('mystery')).toBeUndefined();
  });

  it('[AL-05] a name the package does not export, and a missing export list, give no link (invalid)', () => {
    expect(buildLinks(docs, new Map()).size).toBe(0);
    expect(buildLinks(docs, new Map([['@better-effect/core', new Set(['nothing'])]])).size).toBe(0);
    expect(buildLinks([], exportsOf).size).toBe(0);
  });
});
