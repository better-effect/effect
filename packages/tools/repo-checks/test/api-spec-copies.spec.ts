import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { REPOSITORY_ROOT } from '../src/index.ts';
import { textAtBase } from './support/branch-base.ts';
import type { BaseText } from './support/branch-base.ts';
import { copyProblem, sectionsOf, touchedCopyProblems } from './support/spec-copies.ts';
import type { SpecCopy } from './support/spec-copies.ts';

const AGGREGATE = 'docs/specs/api-spec-all.md';
const CACHE_EXAMPLES = 'docs/specs/api-sources/cache.examples.ts';
const LOADER_NAMES = ['context', 'signal', 'clock', 'random'] as const;
const SOURCE = 'export declare const LIMIT: 3;\nexport declare function f(): void;\n';

const sourceOf = (name: string): string => `docs/specs/api-sources/${name}.d.ts`;
const sectionWith = (code: string): string =>
  `\`@better-effect/demo\`\n\n\`\`\`ts\n${code}\`\`\`\n`;
const demo = (source: string, code: string = source): SpecCopy => ({
  name: 'demo',
  source,
  section: sectionWith(code),
});

function read(file: string): string {
  return readFileSync(path.join(REPOSITORY_ROOT, file), 'utf8');
}

function currentCopies(): readonly SpecCopy[] {
  return [...sectionsOf(read(AGGREGATE))]
    .filter(([name]) => existsSync(path.join(REPOSITORY_ROOT, sourceOf(name))))
    .map(([name, section]) => ({ name, section, source: read(sourceOf(name)) }));
}

const orEmpty = (found: BaseText): string => (found.kind === 'text' ? found.text : '');

function loaderComment(file: string): string {
  const lines = read(file).split('\n');
  const declaration = lines.findIndex((line) => line.startsWith('declare const loadManyOp:'));
  return lines[declaration - 1] ?? '';
}

function missingNames(comment: string): readonly string[] {
  const words = comment.split(/\W+/u);
  return LOADER_NAMES.filter((name) => !words.includes(name));
}

describe('the two copies of an API spec', () => {
  it('[SPCO-01] a section that holds the whole source is a copy', () => {
    expect(copyProblem(demo(SOURCE))).toBeUndefined();
  });

  it('[SPCO-02] a section that lacks a declaration, or only names it in a comment, is no copy and the line is named', () => {
    const [first = '', second = ''] = SOURCE.split('\n');
    expect(copyProblem(demo(SOURCE, `${second}\n`))).toBe(
      `docs/specs/api-spec-all.md, section @better-effect/demo: the declarations are no copy of docs/specs/api-sources/demo.d.ts; it lacks: ${first}`,
    );
    expect(copyProblem(demo(SOURCE, `// LIMIT\n${second}\n`))).toContain(`it lacks: ${first}`);
    expect(copyProblem(demo(SOURCE, `${second}\n${first}\n`))).toContain('the order of its lines');
  });

  it('[SPCO-03] a pair fails when the branch changes one of its two texts, and an old difference does not', () => {
    const old = demo(SOURCE, 'export {};\n');
    expect(touchedCopyProblems([old], () => old)).toStrictEqual([]);
    expect(touchedCopyProblems([old], () => demo('export {};\n', 'export {};\n'))).toHaveLength(1);
    expect(touchedCopyProblems([old], () => demo(SOURCE))).toHaveLength(1);
    expect(touchedCopyProblems([old], () => undefined)).toHaveLength(1);
    expect(touchedCopyProblems([demo(SOURCE)], () => old)).toStrictEqual([]);
  });

  it('[SPCO-04] a text with no package section has no pair', () => {
    expect([...sectionsOf('')]).toStrictEqual([]);
    expect([...sectionsOf(`# API spec: no package\n`)]).toStrictEqual([]);
    expect([...sectionsOf(`# API spec: ${sectionWith('')}`).keys()]).toStrictEqual(['demo']);
  });

  it('[SPCO-05] each API spec that this branch changes has the same text in both files', () => {
    const base = textAtBase(AGGREGATE);
    expect(base.kind).toBe('text');
    const old = sectionsOf(orEmpty(base));
    const copies = currentCopies();
    expect(copies.map(({ name }) => name)).toContain('schedule');
    const problems = touchedCopyProblems(copies, (name) => {
      const section = old.get(name);
      const source = textAtBase(sourceOf(name));
      return section === undefined || source.kind !== 'text'
        ? undefined
        : { name, section, source: source.text };
    });
    expect(problems).toStrictEqual([]);
  });

  it('[SPCO-4335-1] the comment of cache example 4 in the source names the loader parameter and its fields', () => {
    const comment = loaderComment(CACHE_EXAMPLES);
    expect(comment).toMatch(/^\/\/ 4\. /u);
    expect(missingNames(comment)).toStrictEqual([]);
  });

  it('[SPCO-4335-2] the comment of cache example 4 in the aggregate names the loader parameter and its fields', () => {
    const comment = loaderComment(AGGREGATE);
    expect(comment).toMatch(/^\/\/ 4\. /u);
    expect(missingNames(comment)).toStrictEqual([]);
  });
});
