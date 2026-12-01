/*
Feature: Effect exports linked to better-effect exports by their replacement text (tools/scripts/api-map-links.ts)
  As a maintainer reading the API map
  I want each better-effect export to name the Effect exports that become it
  So that the upgrade from Effect 3 and 4 can be followed from either side

  These unit tests are generated from this BDD description; they run on small modules built in the test.

  Scenario: [AL-01] the code spans of a cell are the text between backticks (valid, edge)
    Given a cell with prose and two code spans, and a cell with no code
    Then only the code is read; a cell without code has no identifiers

  Scenario: [AL-02] identifiers skip member names and object keys (edge)
    Given `a.map(f)`, `{ timeout: 5 }` and `fn(timeout)`
    Then `map` and the key `timeout` are skipped, `fn` and the argument `timeout` are read, and a name appears once

  Scenario: [AL-03] the leading name is the first word of the first code span after keywords (valid, edge)
    Given `await run(op, deps)`, `const x = await settle(sub)`, `new Thing()` and prose without code
    Then the names are run, settle, Thing and none

  Scenario: [AL-04] packages named in a replacement text, default core (valid)
    Given a text naming @better-effect/schedule and @better-effect/core, and a text naming none
    Then the first gives both packages, the second gives @better-effect/core

  Scenario: [AL-05] a name is linked only when its package exports it, and primary only when it leads (valid, invalid)
    Given Effect modules and the export lists of two packages
    Then run leads in runSync and is "used" in log; an identifier the package does not export is never linked
    And the label has the module and the name, with the package folder for a package other than effect
    And an unknown package or no export list gives no link
*/
import { describe, expect, it } from '@rstest/core';
import {
  buildLinks,
  codeSpans,
  identifiersIn,
  leadingName,
  packagesNamed,
} from '../api-map-links.ts';
import { parseBundle } from '../render-export-migration.ts';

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
    expect(codeSpans('write `a(b)` then `c` and done')).toEqual(['a(b)', 'c']);
    expect(codeSpans('nothing to write')).toEqual([]);
    expect(identifiersIn('nothing to write')).toEqual([]);
  });

  it('[AL-02] skips members and object keys, once per name', () => {
    expect(identifiersIn('`a.map(f)`')).toEqual(['a', 'f']);
    expect(identifiersIn('`{ timeout: 5 }`')).toEqual([]);
    expect(identifiersIn('`fn(timeout, timeout)`')).toEqual(['fn', 'timeout']);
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
    ).toEqual(['@better-effect/schedule', '@better-effect/core']);
    expect(packagesNamed('`ok(1)`')).toEqual(['@better-effect/core']);
  });
});

describe('buildLinks', () => {
  const docs = [
    ...parseBundle(
      'C01.md',
      module('effect/Effect', [
        '| `runSync` | const | `not-needed` | `await run(op, deps)` | |',
        '| `log` | const | `platform` | `const o = await use(run(sub)); console.info(o, mystery)` | |',
        '| `retry` | const | `package` | `retry(op, { times })` from `@better-effect/schedule` | |',
      ]),
    ),
    ...parseBundle('C02.md', module('ai/Chat', ['| `send` | const | `core` | `run(chat)` | |'])),
  ];
  const exportsOf = new Map([
    ['@better-effect/core', new Set(['run', 'op'])],
    ['@better-effect/schedule', new Set(['retry'])],
  ]);

  it('[AL-05] links by package, primary only when leading', () => {
    const links = buildLinks(docs, exportsOf);
    const run = links.get('@better-effect/core')?.get('run') ?? [];
    expect(run.map((r) => [r.label, r.primary])).toEqual([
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
    ).toEqual(['Effect.retry']);
    expect(links.get('@better-effect/core')?.get('mystery')).toBeUndefined();
  });

  it('[AL-05] a name the package does not export, and a missing export list, give no link (invalid)', () => {
    expect(buildLinks(docs, new Map()).size).toBe(0);
    expect(buildLinks(docs, new Map([['@better-effect/core', new Set(['nothing'])]])).size).toBe(0);
    expect(buildLinks([], exportsOf).size).toBe(0);
  });
});
