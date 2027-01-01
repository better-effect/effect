import { describe, expect, it } from '@rstest/core';

import { formatFinding } from '../vocabulary-match.ts';
import { surfaceOccurrences } from '../vocabulary-surface.ts';
import {
  DURATION,
  DURATION_NAME,
  INDEX,
  RUN_OPTIONS,
  entry,
  find,
  inSurface,
  makeRoot,
  places,
  useVocabularyFixtures,
} from './support/vocabulary-check.ts';
import type { Entry } from './support/vocabulary-check.ts';

useVocabularyFixtures();

function importTypeRoot(): string {
  return makeRoot({
    demo: {
      files: {
        'src/index.ts': [
          "export function go(options: import('./x.js').Opts): void {}",
          "export function deep(options: import('./x.js').Space.Opts): void {}",
          '',
        ].join('\n'),
        'src/x.ts': [
          'export interface Opts { readonly timeoutMs: number }',
          'export namespace Space {',
          '  export interface Opts { readonly idleMs: number }',
          '}',
          '',
        ].join('\n'),
      },
    },
  });
}

describe('finding names', () => {
  it('[V-08] banned declared names of the public surface are found (valid)', () => {
    const root = makeRoot({
      demo: [
        'export class RunContext {}',
        'export interface Opts { readonly timeoutMs?: number }',
        'export function go(retryAfterMs: number, o?: Opts): void {}',
        '',
      ].join('\n'),
    });
    const findings = inSurface(root, [RUN_OPTIONS, DURATION]);
    const duration = { file: INDEX, chosen: DURATION_NAME, decision: ['DL-168'] };

    expect(
      findings.map(({ file, line, name, chosen, decision }) => ({
        file,
        line,
        name,
        chosen,
        decision,
      })),
    ).toEqual([
      { file: INDEX, line: 1, name: 'RunContext', chosen: 'RunOptions', decision: ['Q59'] },
      { ...duration, line: 2, name: 'timeoutMs' },
      { ...duration, line: 3, name: 'retryAfterMs' },
    ]);
    expect(findings.slice(0, 1).map((found) => formatFinding(found))).toEqual([
      `${INDEX}:1: vocabulary RunContext: use RunOptions (Q59)`,
    ]);
  });

  it('[V-09] a banned name counts only for the owners of its entry (valid)', () => {
    const root = makeRoot({
      demo: [
        'export interface FakeClock { set(t: number): void }',
        'export interface Store { set(k: string): void }',
        'export interface TaskMap { remove(k: string): void }',
        'export interface TaskMapOptions { remove(k: string): void }',
        '',
      ].join('\n'),
    });
    const entries = [
      entry('set', [{ kind: 'member', of: ['FakeClock'] }]),
      entry('remove', [{ kind: 'member', of: ['TaskMap*'], except: ['TaskMapOptions'] }]),
    ];

    expect(places(inSurface(root, entries))).toEqual([`${INDEX}:1 set`, `${INDEX}:3 remove`]);
  });

  it('[V-10] an error class and its name tag are found separately (valid)', () => {
    const root = makeRoot({
      demo: [
        'declare function NamedError(tag: string): new <Fields>() => object;',
        "export class TimeoutError extends NamedError('TimeoutError')<{}> {}",
        "export type AbortName = 'TimeoutError' | 'AbortError';",
        '',
      ].join('\n'),
    });
    const findings = inSurface(root, [
      entry('TimeoutError', [{ kind: 'class' }, { kind: 'literal', of: ['*Error'] }]),
    ]);

    expect(findings.map((found) => `${String(found.line)} ${found.kind}`).toSorted()).toEqual([
      '2 class',
      '2 literal',
    ]);
  });

  it('[V-11] the pattern needs a lower-case letter before the unit, and allowed names stay legal (valid)', () => {
    const root = makeRoot({
      demo: [
        'export interface Opts { timeoutMs: number; ms: number; Seconds: number }',
        'export function wait(intervalSecs: number): void {}',
        '',
      ].join('\n'),
    });
    const occurrences = surfaceOccurrences(root);
    const names = (item: Entry): readonly string[] =>
      find([item], occurrences).map((found) => found.name);

    expect(names(DURATION)).toEqual(['timeoutMs', 'intervalSecs']);
    expect(names({ ...DURATION, allowed: ['timeoutMs'] })).toEqual(['intervalSecs']);
  });

  it('[V-12] every reachable declaration of every source entry is checked, for every package that reaches it (valid)', () => {
    const deep = makeRoot({
      demo: {
        files: {
          'src/index.ts': [
            'interface HiddenOpts { readonly idleMs: number }',
            'export function hidden(o: HiddenOpts): void {}',
            'interface A { b: B }',
            'interface B { a: A }',
            'export function cycle(a: A): void {}',
            'interface Level1 { next: Level2 }',
            'interface Level2 { next: Level3 }',
            'interface Level3 { next: Level4 }',
            'interface Level4 { readonly windowMs: number }',
            'export function start(o: Level1): void {}',
            '',
          ].join('\n'),
          'src/extra.ts': 'export class RunContext {}\n',
        },
        exports: { '.': './src/index.ts', './extra': './src/extra.ts' },
      },
    });

    expect(places(inSurface(deep, [DURATION, RUN_OPTIONS]))).toEqual([
      'packages/demo/src/extra.ts:1 RunContext',
      `${INDEX}:1 idleMs`,
      `${INDEX}:9 windowMs`,
    ]);
    for (const [owner, user] of [
      ['alpha', 'zeta'],
      ['zeta', 'alpha'],
    ] as const) {
      const root = makeRoot({
        [owner]: 'export interface Shared { readonly windowMs: number }\n',
        [user]: [
          `import type { Shared } from '../../${owner}/src/index.ts';`,
          'export function use(s: Shared): void {}',
          '',
        ].join('\n'),
      });
      const occurrences = surfaceOccurrences(root);
      const found = (only?: string): readonly string[] =>
        places(
          find(
            [
              entry('windowMs', [
                { kind: 'member', ...(only === undefined ? {} : { package: [only] }) },
              ]),
            ],
            occurrences,
          ),
        );
      const once = [`packages/${owner}/src/index.ts:1 windowMs`];

      expect([found('alpha'), found('zeta'), found(), found('other')]).toEqual([
        once,
        once,
        once,
        [],
      ]);
    }
  });

  it('[V-1239-1] [regression] a member of a default-exported class, named or anonymous, is found like one of a named export (valid)', () => {
    const heads = ['class Runner', 'default class Runner', 'default class'];
    for (const head of heads) {
      const root = makeRoot({ demo: `export ${head} { readonly timeoutMs = 1; }\n` });
      expect(places(inSurface(root, [DURATION]))).toEqual([`${INDEX}:1 timeoutMs`]);
    }
  });

  it('[V-1239-2] [regression] default is not recorded as an export name (valid)', () => {
    for (const head of ['default class Runner', 'default class']) {
      const root = makeRoot({ demo: `export ${head} { readonly timeoutMs = 1; }\n` });
      const names = surfaceOccurrences(root).map((found) => `${found.kind} ${found.name}`);
      expect(names).toEqual(['member timeoutMs']);
    }
  });

  it('[V-1239-3] [regression] a member reached only through an import type, also a qualified one, is found at its declaration (valid)', () => {
    expect(places(inSurface(importTypeRoot(), [DURATION]))).toEqual([
      'packages/demo/src/x.ts:1 timeoutMs',
      'packages/demo/src/x.ts:3 idleMs',
    ]);
  });

  it('[V-1239-4] [regression] the module specifier of an import type is not recorded as a literal (valid)', () => {
    const occurrences = surfaceOccurrences(importTypeRoot());
    expect(occurrences.filter((found) => found.kind === 'literal')).toEqual([]);
  });
});
