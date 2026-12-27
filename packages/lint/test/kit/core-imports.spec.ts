import assert from 'node:assert/strict';
import type { Node } from '@oxlint/plugins';
import { describe, expect, it } from '@rstest/core';
import { asNode, asRecord, isRecord } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { nodeOf, parse } from '../support/parse.ts';
import type { Parsed } from '../support/parse.ts';
import { contextOf } from '../support/fakes.ts';
import { createCoreImports } from '../../src/kit/core-ops.ts';

interface Tracker {
  read: (program: Node) => void;
  names: () => ReadonlyMap<string, string>;
  memberOf: (callee: unknown) => string | undefined;
  isImported: (callee: unknown, member: string) => boolean;
  isLocalAirlock: (callee: NodeRecord, ...rest: never[]) => boolean;
}

const programOf = (parsed: Parsed): Node => parsed.program;

function calleeOf(parsed: Parsed, call: string): NodeRecord {
  const callee = asRecord(nodeOf(parsed, 'CallExpression', call))['callee'];
  assert(isRecord(callee), `the call ${call} has no callee`);
  return callee;
}

function trackerFor(code: string): { readonly core: Tracker; readonly parsed: Parsed } {
  const parsed = parse(code);
  return { core: createCoreImports(contextOf(parsed.sourceCode)), parsed };
}

function readerOf(code: string): { readonly core: Tracker; readonly parsed: Parsed } {
  const found = trackerFor(code);
  found.core.read(programOf(found.parsed));
  return found;
}

const ALIASED = [
  "import { run as go } from '@better-effect/core';",
  "import * as core from '@better-effect/core';",
  'go(first);',
  'core.scope(second);',
].join('\n');

const OTHERS = [
  "import { run } from 'other';",
  "import { race } from '@better-effect/core';",
  "import * as core from '@better-effect/core';",
  'run(first);',
  'function inner(race, core) { race(second); core.scope(third); }',
  'race(fourth);',
].join('\n');

const AIRLOCKS = [
  "import { airlock } from '@better-effect/core';",
  'const wrap = airlock({ times: 0 });',
  'function held() {',
  '  const inner = airlock({ times: 0 });',
  '  inner(fifth);',
  '}',
  'airlock({ times: 0 })(first);',
  'other({})(second);',
  'wrap(third);',
  'tools.wrap(fourth);',
].join('\n');

const PLAIN = [
  "import { airlock } from '@better-effect/core';",
  'declare function make(): (callback: unknown) => unknown;',
  'const wrap = make();',
  'let kept = airlock({ times: 0 });',
  'wrap(third);',
  'kept(sixth);',
  'ghost(seventh);',
].join('\n');

describe('createCoreImports', () => {
  it('[CI-01] a bare alias and a namespace member are named and resolve to their import', () => {
    const { core, parsed } = readerOf(ALIASED);
    const bare = calleeOf(parsed, 'go(first)');
    const member = calleeOf(parsed, 'core.scope(second)');
    expect([...core.names()]).toStrictEqual([['go', 'run']]);
    expect([core.memberOf(bare), core.memberOf(member)]).toStrictEqual(['run', 'scope']);
    expect([core.isImported(bare, 'run'), core.isImported(member, 'scope')]).toStrictEqual([
      true,
      true,
    ]);
  });

  it('[CI-02] another library, a shadowed name and another member are told apart (invalid)', () => {
    const { core, parsed } = readerOf(OTHERS);
    const foreign = calleeOf(parsed, 'run(first)');
    const shadowed = calleeOf(parsed, 'race(second)');
    const shadowedMember = calleeOf(parsed, 'core.scope(third)');
    const plain = calleeOf(parsed, 'race(fourth)');
    expect(core.memberOf(foreign)).toBeUndefined();
    expect(core.isImported(foreign, 'run')).toBe(false);
    expect([core.memberOf(shadowed), core.memberOf(shadowedMember)]).toStrictEqual([
      undefined,
      undefined,
    ]);
    expect(core.memberOf(plain)).toBe('race');
    expect(core.isImported(shadowed, 'race')).toBe(false);
    expect(core.isImported(shadowedMember, 'scope')).toBe(false);
    expect([core.isImported(plain, 'race'), core.isImported(plain, 'scope')]).toStrictEqual([
      true,
      false,
    ]);
  });

  it('[CI-03] nothing is known before a file is read or after an empty one (exceptional)', () => {
    const { core, parsed } = trackerFor(ALIASED);
    const bare = calleeOf(parsed, 'go(first)');
    const answers = (callee: unknown): readonly unknown[] => [
      core.names().size,
      core.memberOf(callee),
      core.isImported(callee, 'run'),
    ];
    const unknown = [0, undefined, false];
    expect(answers(bare)).toStrictEqual(unknown);
    expect(answers(undefined)).toStrictEqual(unknown);
    expect(answers(null)).toStrictEqual(unknown);
    core.read(programOf(parsed));
    expect(answers(bare)).toStrictEqual([1, 'run', true]);
    core.read(asNode({}));
    expect(answers(bare)).toStrictEqual(unknown);
  });

  it('[CI-04] an airlock applied directly or named by a const in scope is a local airlock', () => {
    const { core, parsed } = readerOf(AIRLOCKS);
    expect([
      core.isLocalAirlock(calleeOf(parsed, 'airlock({ times: 0 })(first)')),
      core.isLocalAirlock(calleeOf(parsed, 'wrap(third)')),
      core.isLocalAirlock(calleeOf(parsed, 'inner(fifth)')),
    ]).toStrictEqual([true, true, true]);
  });

  it('[CI-05] other callees are no local airlock (invalid)', () => {
    const { core, parsed } = readerOf(AIRLOCKS);
    const plain = readerOf(PLAIN);
    expect([
      core.isLocalAirlock(calleeOf(parsed, 'other({})(second)')),
      core.isLocalAirlock(calleeOf(parsed, 'tools.wrap(fourth)')),
      plain.core.isLocalAirlock(calleeOf(plain.parsed, 'wrap(third)')),
      plain.core.isLocalAirlock(calleeOf(plain.parsed, 'kept(sixth)')),
      plain.core.isLocalAirlock(calleeOf(plain.parsed, 'ghost(seventh)')),
    ]).toStrictEqual([false, false, false, false, false]);
  });

  it('[CI-06] a malformed callee is no local airlock (exceptional)', () => {
    const { core } = readerOf(AIRLOCKS);
    expect(core.isLocalAirlock({})).toBe(false);
    expect(core.isLocalAirlock({ type: 'Identifier', name: 5 })).toBe(false);
  });
});
