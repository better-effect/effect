/*
@lint @EA-03
Feature: createCoreImports tracks the core imports of the file being linted
  As a rule author
  I want one holder of the core names and namespaces of a file
  So that each rule asks the same questions in the same way
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [CI-01] a bare alias and a namespace member are named and resolve to their import
    Given a file that imports a core function under another name and the whole core module
    When the tracker has read it
    Then names lists the local name with its export
    And memberOf names both callees and isImported is true for both

  Scenario: [CI-02] another library, a shadowed name and another member are told apart (invalid)
    Given a file with a function of another library, parameters that shadow the core names and a plain core call
    When the tracker has read it
    Then the function of the other library is not named
    And a shadowed callee is still named by memberOf but isImported is false for it
    And isImported is false for a member the callee does not name

  Scenario: [CI-03] nothing is known before a file is read or after an empty one (exceptional)
    Given a tracker that has read nothing, and the values undefined and null as callees
    When it is asked, and asked again after it reads a program without a body
    Then every answer is undefined, false or empty and nothing throws

  Scenario: [CI-04] an airlock applied directly or named in the constants is a local airlock
    Given a core airlock applied directly and a call of a constant listed as an airlock
    When isLocalAirlock reads their callees
    Then both are true

  Scenario: [CI-05] other callees are no local airlock (invalid)
    Given a direct call of another factory, a name that is not listed and a member of an object
    When isLocalAirlock reads their callees
    Then each is false

  Scenario: [CI-06] a malformed callee is no local airlock (exceptional)
    Given an empty record and an identifier whose name is not a string
    When isLocalAirlock reads them
    Then each is false and nothing throws

Unit tests are generated from this BDD description.
*/

import type { Context, Node } from '@oxlint/plugins';
import { describe, expect, it } from '@rstest/core';
import { asNode, asRecord } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { nodeOf, parse } from '../support/parse.ts';
import type { Parsed } from '../support/parse.ts';

interface Tracker {
  read(program: Node): void;
  names(): ReadonlyMap<string, string>;
  memberOf(callee: unknown): string | undefined;
  isImported(callee: unknown, member: string): boolean;
  isLocalAirlock(callee: NodeRecord, constants: ReadonlySet<string>): boolean;
}

type Factory = (context: Context) => Tracker;

const isFactory = (value: unknown): value is Factory => typeof value === 'function';

async function load(): Promise<Factory> {
  const found: unknown = Reflect.get(
    await import('../../src/kit/core-ops.ts'),
    'createCoreImports',
  );
  if (!isFactory(found)) throw new Error('src/kit/core-ops.ts exports no createCoreImports');
  return found;
}

const programOf = (parsed: Parsed): Node => parsed.program;

const calleeOf = (parsed: Parsed, call: string): NodeRecord =>
  asRecord(nodeOf(parsed, 'CallExpression', call))['callee'] as NodeRecord;

/** A tracker for the file `code`, which it has not read yet. */
async function trackerFor(
  code: string,
): Promise<{ readonly core: Tracker; readonly parsed: Parsed }> {
  const create = await load();
  const parsed = parse(code);
  const context = { sourceCode: parsed.sourceCode } as unknown as Context;
  return { core: create(context), parsed };
}

async function readerOf(
  code: string,
): Promise<{ readonly core: Tracker; readonly parsed: Parsed }> {
  const found = await trackerFor(code);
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
  'airlock({ times: 0 })(first);',
  'other({})(second);',
  'wrap(third);',
  'tools.wrap(fourth);',
].join('\n');

const NONE: ReadonlySet<string> = new Set();
const WRAP: ReadonlySet<string> = new Set(['wrap']);

describe('createCoreImports', () => {
  it('[CI-01] a bare alias and a namespace member are named and resolve to their import', async () => {
    const { core, parsed } = await readerOf(ALIASED);
    const bare = calleeOf(parsed, 'go(first)');
    const member = calleeOf(parsed, 'core.scope(second)');
    expect([...core.names()]).toEqual([['go', 'run']]);
    expect([core.memberOf(bare), core.memberOf(member)]).toEqual(['run', 'scope']);
    expect([core.isImported(bare, 'run'), core.isImported(member, 'scope')]).toEqual([true, true]);
  });

  it('[CI-02] another library, a shadowed name and another member are told apart (invalid)', async () => {
    const { core, parsed } = await readerOf(OTHERS);
    const foreign = calleeOf(parsed, 'run(first)');
    const shadowed = calleeOf(parsed, 'race(second)');
    const shadowedMember = calleeOf(parsed, 'core.scope(third)');
    const plain = calleeOf(parsed, 'race(fourth)');
    expect(core.memberOf(foreign)).toBeUndefined();
    expect(core.isImported(foreign, 'run')).toBe(false);
    expect([core.memberOf(shadowed), core.memberOf(shadowedMember)]).toEqual(['race', 'scope']);
    expect(core.isImported(shadowed, 'race')).toBe(false);
    expect(core.isImported(shadowedMember, 'scope')).toBe(false);
    expect([core.isImported(plain, 'race'), core.isImported(plain, 'scope')]).toEqual([
      true,
      false,
    ]);
  });

  it('[CI-03] nothing is known before a file is read or after an empty one (exceptional)', async () => {
    const { core, parsed } = await trackerFor(ALIASED);
    const bare = calleeOf(parsed, 'go(first)');
    const answers = (callee: unknown): readonly unknown[] => [
      core.names().size,
      core.memberOf(callee),
      core.isImported(callee, 'run'),
    ];
    const unknown = [0, undefined, false];
    expect(answers(bare)).toEqual(unknown);
    expect(answers(undefined)).toEqual(unknown);
    expect(answers(null)).toEqual(unknown);
    core.read(programOf(parsed));
    expect(answers(bare)).toEqual([1, 'run', true]);
    core.read(asNode({}));
    expect(answers(bare)).toEqual(unknown);
  });

  it('[CI-04] an airlock applied directly or named in the constants is a local airlock', async () => {
    const { core, parsed } = await readerOf(AIRLOCKS);
    expect(core.isLocalAirlock(calleeOf(parsed, 'airlock({ times: 0 })(first)'), NONE)).toBe(true);
    expect(core.isLocalAirlock(calleeOf(parsed, 'wrap(third)'), WRAP)).toBe(true);
  });

  it('[CI-05] other callees are no local airlock (invalid)', async () => {
    const { core, parsed } = await readerOf(AIRLOCKS);
    expect(core.isLocalAirlock(calleeOf(parsed, 'other({})(second)'), WRAP)).toBe(false);
    expect(core.isLocalAirlock(calleeOf(parsed, 'wrap(third)'), NONE)).toBe(false);
    expect(core.isLocalAirlock(calleeOf(parsed, 'tools.wrap(fourth)'), WRAP)).toBe(false);
  });

  it('[CI-06] a malformed callee is no local airlock (exceptional)', async () => {
    const { core } = await readerOf(AIRLOCKS);
    expect(core.isLocalAirlock({}, WRAP)).toBe(false);
    expect(core.isLocalAirlock({ type: 'Identifier', name: 5 }, WRAP)).toBe(false);
  });
});
