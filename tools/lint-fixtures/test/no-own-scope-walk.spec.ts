import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import plugin from '../../lint-local/local.plugin.ts';
import { lintRule, reportsOfRule } from '../../scripts/test/support/local-rule-lint.ts';

const RULE_NAME = 'no-own-scope-walk';
const FILE = 'packages/lint/src/rules/sample.ts';
const REPOSITORY_ROOT = path.resolve(import.meta.dirname, '../../..');
const KIT = 'packages/lint/src/kit';
const GUIDE = 'ai-sdlc/repository/knowledge/code.md';
const MESSAGE_TEXT = [
  'This function walks the scopes by hand. A hand walk misses cases that the shared readers cover.',
  'Fix: call a shared reader and delete the loop.',
  '  the variable: visibleVariable(scopeOf(context, node), name)',
  '  the first variable that passes a test: variableNamed(scope, name, accepts)',
  '  the value behind a name: bindingOf(context, node)',
  'They are in packages/lint/src/kit/ (node-guards.ts, imports.ts, local-binding.ts).',
  'Guide: ai-sdlc/repository/knowledge/code.md, section "Names in lint rules"',
].join('\n');

const linesOf = (code: string): readonly (readonly [string, number])[] =>
  reportsOfRule(RULE_NAME, code, FILE).map(([id, line]) => [id, line]);

const WALKS: readonly (readonly [label: string, code: string, line: number])[] = [
  [
    'a while loop',
    `function shadowed(scope, name) {
  while (scope !== null) {
    if (scope.set.has(name)) return true;
    scope = scope.upper;
  }
  return false;
}`,
    3,
  ],
  [
    'a for loop in an arrow function',
    `const find = (scope, name) => {
  for (let at = scope; at; at = at.upper) {
    const found = at.set.get(name);
    if (found) return found;
  }
};`,
    3,
  ],
  [
    'optional reads',
    `function find(scope, name) {
  let at = scope;
  while (at) {
    if (at?.set.get(name)) return at;
    at = at?.upper;
  }
}`,
    4,
  ],
  [
    'a function that calls itself with the parent scope',
    `function find(scope, name) {
  if (scope === null) return undefined;
  return scope.set.get(name) ?? find(scope.upper, name);
}`,
    3,
  ],
  [
    'an arrow function that calls itself',
    `const find = (scope, name) =>
  scope?.set.get(name) ?? find(scope.upper, name);`,
    2,
  ],
];

const READS: readonly (readonly [label: string, code: string])[] = [
  ['one scope with no walk', 'const own = (scope, name) => scope.set.get(name)?.references ?? [];'],
  [
    'a shared reader that starts at the parent scope',
    'const outer = (scope, name) => !scope.set.has(name) && visibleVariable(scope.upper, name);',
  ],
  [
    'a walk that reads no name',
    'function depth(scope) { let n = 0; while (scope) { n += 1; scope = scope.upper; } return n; }',
  ],
  ['a map that is no scope', 'const read = (names, key) => names.get(key) ?? names.has(key);'],
  [
    'a walk and a read in two functions',
    `function top(scope) { while (scope.upper) scope = scope.upper; return scope; }
function own(scope, name) { return scope.set.has(name); }`,
  ],
];

describe('no-own-scope-walk', () => {
  for (const [label, code, line] of WALKS) {
    it(`[OSW-01] ${label} is reported at its read of a name`, () => {
      expect(linesOf(code)).toStrictEqual([['ownWalk', line]]);
    });
  }

  for (const [label, code] of READS) {
    it(`[OSW-02] ${label} is silent`, () => {
      expect(linesOf(code)).toStrictEqual([]);
    });
  }

  it('[OSW-03] an empty file, a computed member and a walk at the top of the module do not throw (exceptional)', () => {
    expect(linesOf('')).toStrictEqual([]);
    expect(linesOf("while (at) { at['set'].get(name); at = at['upper']; }")).toStrictEqual([]);
    expect(linesOf('while (at) { at.set.get(name); at = at.upper; }')).toStrictEqual([
      ['ownWalk', 1],
    ]);
  });

  it('[OSW-04] a second file starts with no state of the first one', () => {
    const [walk] = WALKS;
    expect(linesOf(walk?.[1] ?? '')).toHaveLength(1);
    expect(linesOf('const own = (scope, name) => scope.set.get(name);')).toStrictEqual([]);
  });

  it('[OSW-05] the message is whole, and each reader and the guide that it names exist', () => {
    expect(Object.keys(plugin.rules)).toContain(RULE_NAME);
    const found = lintRule(RULE_NAME, WALKS[0]?.[1] ?? '', FILE);
    expect(found.map(({ message }) => message)).toStrictEqual([MESSAGE_TEXT]);
    const readers: readonly (readonly [string, string])[] = [
      ['node-guards.ts', 'visibleVariable'],
      ['imports.ts', 'scopeOf'],
      ['imports.ts', 'variableNamed'],
      ['local-binding.ts', 'bindingOf'],
    ];
    for (const [file, name] of readers) {
      const text = readFileSync(path.join(REPOSITORY_ROOT, KIT, file), 'utf8');
      expect(text, name).toContain(`export function ${name}(`);
    }
    expect(existsSync(path.join(REPOSITORY_ROOT, GUIDE))).toBe(true);
  });
});
