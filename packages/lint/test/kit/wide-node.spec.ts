import { describe, expect, it } from '@rstest/core';
import { asRecord, childNodes, descendantNodes, descendantsInOrder } from '../../src/kit/ast.ts';
import type { YagniRule } from '../../src/kit/create-rule.ts';
import { collectEffectBindings } from '../../src/kit/effect-bindings.ts';
import { replacedImportEdits } from '../../src/kit/import-kind.ts';
import { hasPendingInnerUse } from '../../src/kit/ownership.ts';
import { migrateConcurrencyRule } from '../../src/rules/migrate-concurrency.ts';
import {
  allIdentifierNames,
  ownNodes,
} from '../../src/rules/migrate-error-handling/catch-cause-nodes.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';
import { migratePipeRule } from '../../src/rules/migrate-pipe.ts';
import { migrateResourcesRule } from '../../src/rules/migrate-resources.ts';
import { flippedFailureTag, flippedTagEdits } from '../../src/rules/migrate-run/flip-tag.ts';
import { callsSyncPlainFunction } from '../../src/rules/migrate-run/run-sync.ts';
import { migrateTimeRule } from '../../src/rules/migrate-time.ts';
import { isClockFixture } from '../../src/rules/migrate-time/clock-fixture.ts';
import { planMovers, singleFakeClockName } from '../../src/rules/migrate-time/clock.ts';
import { lintWith, nodeOf, parse } from '../support/parse.ts';

const INTERPOLATIONS = 200_000;
const CHILDREN = 2 * INTERPOLATIONS + 1;
const NODES_AROUND = ['VariableDeclaration', 'VariableDeclarator', 'Identifier', 'TemplateLiteral'];
const TIMEOUT_MS = 60_000;
const WIDE = ['`', '${0}'.repeat(INTERPOLATIONS), '`'].join('');
const lines = (...rows: readonly string[]): string => rows.join('\n');
const WIDE_FILE = `const wide = ${WIDE};`;
const CLOCK_FILE = lines('const clock = fakeClock({ now: 1 });', 'read(clock);', WIDE_FILE);
const FLIPPED_FILE = lines(
  'const failure = flip(job);',
  `read(${WIDE});`,
  'expect(failure).toBeInstanceOf(NotFound);',
  'read(failure._tag);',
);
const countOf = (items: readonly unknown[]): number => items.length;
const reportsOf = (rule: YagniRule, code: string): readonly unknown[] =>
  lintWith(rule, code).map((message) => message.messageId);

describe('a node with 400,001 children', () => {
  it(
    '[WN-01] [regression] the kit traversals return every child',
    () => {
      const wide = asRecord(nodeOf(parse(WIDE_FILE), 'TemplateLiteral'));
      expect(countOf(childNodes(wide))).toBe(CHILDREN);
      expect(countOf(descendantNodes(wide))).toBe(CHILDREN);
      expect(countOf(descendantsInOrder(wide))).toBe(CHILDREN);
    },
    TIMEOUT_MS,
  );

  it(
    '[WN-02] hasPendingInnerUse reads it',
    () => {
      const parsed = parse(lines("import { Effect } from 'effect';", `wrap(${WIDE});`));
      const bindings = collectEffectBindings(parsed.program);
      expect(hasPendingInnerUse(nodeOf(parsed, 'CallExpression'), bindings)).toBe(false);
    },
    TIMEOUT_MS,
  );

  it(
    '[WN-03] replacedImportEdits reads it',
    () => {
      const call = 'orElse(job, other)';
      const text = lines(
        "import { op, orElse } from '@better-effect/core';",
        `export const out = ${call};`,
        'export const kept = op;',
        WIDE_FILE,
      );
      const start = text.indexOf(call);
      const program = asRecord(parse(text).program);
      const edits = replacedImportEdits(text, program, [start, start + call.length], 'other()');
      expect(edits.map((edit) => edit.text)).toStrictEqual(['op']);
    },
    TIMEOUT_MS,
  );

  it(
    '[WN-04] migrate-pipe reads it',
    () => {
      const code = lines(
        "import { Effect, pipe } from 'effect';",
        `export const out = pipe(${WIDE}, Effect.map(f));`,
      );
      expect(reportsOf(migratePipeRule, code)).toStrictEqual(['autoPipe']);
    },
    TIMEOUT_MS,
  );

  it(
    '[WN-05] migrate-concurrency reads it after a fork',
    () => {
      const code = lines(
        "import { Effect } from 'effect';",
        'export const job = op()(async ({ use }) => {',
        '  await use(Effect.fork(work));',
        `  ${WIDE_FILE}`,
        '});',
      );
      expect(reportsOf(migrateConcurrencyRule, code)).toStrictEqual(['autoScope']);
    },
    TIMEOUT_MS,
  );

  it(
    '[WN-06] ownNodes returns every node',
    () => {
      const program = asRecord(parse(WIDE_FILE).program);
      expect(countOf(ownNodes(program))).toBe(CHILDREN + NODES_AROUND.length);
    },
    TIMEOUT_MS,
  );

  it(
    '[WN-07] allIdentifierNames reads it',
    () => {
      const names = new Set<string>();
      allIdentifierNames(asRecord(parse(WIDE_FILE).program), names);
      expect([...names]).toStrictEqual(['wide']);
    },
    TIMEOUT_MS,
  );

  it(
    '[WN-08] migrate-gen reads it beside a generator',
    () => {
      const code = lines(
        "import { Effect } from 'effect';",
        'export const job = Effect.gen(function* () { return yield* other; });',
        WIDE_FILE,
      );
      expect(reportsOf(migrateGenRule, code)).toStrictEqual(['autoGen']);
    },
    TIMEOUT_MS,
  );

  it(
    '[WN-09] flippedTagEdits reads it',
    () => {
      const declarator = asRecord(nodeOf(parse(FLIPPED_FILE), 'VariableDeclarator'));
      expect(countOf(flippedTagEdits(declarator, FLIPPED_FILE))).toBe(1);
    },
    TIMEOUT_MS,
  );

  it(
    '[WN-10] flippedFailureTag reads it',
    () => {
      const declarator = asRecord(nodeOf(parse(FLIPPED_FILE), 'VariableDeclarator'));
      expect(flippedFailureTag(declarator)).toBe('NotFound');
    },
    TIMEOUT_MS,
  );

  it(
    '[WN-11] callsSyncPlainFunction reads it',
    () => {
      const parsed = parse(lines(`const load = () => ${WIDE};`, 'load();'));
      const call = asRecord(nodeOf(parsed, 'CallExpression'));
      expect(callsSyncPlainFunction(parsed.sourceCode, call)).toBe(true);
    },
    TIMEOUT_MS,
  );

  it(
    '[WN-12] singleFakeClockName reads it',
    () => {
      const program = asRecord(parse(CLOCK_FILE).program);
      expect(singleFakeClockName(program, new Map())).toBe('clock');
    },
    TIMEOUT_MS,
  );

  it(
    '[WN-13] planMovers reads it',
    () => {
      const { program, sourceCode } = parse(CLOCK_FILE);
      const context = { bindings: new Map(), sourceCode, filename: 'file.ts', clockName: 'clock' };
      expect(planMovers(asRecord(program), context, () => false).size).toBe(0);
    },
    TIMEOUT_MS,
  );

  it(
    '[WN-14] isClockFixture reads it',
    () => {
      const parsed = parse(CLOCK_FILE);
      const clock = asRecord(nodeOf(parsed, 'Identifier', 'clock'));
      expect(isClockFixture(clock, parsed.sourceCode, new Map())).toBe(true);
    },
    TIMEOUT_MS,
  );

  it(
    '[WN-15] migrate-time reads it inside a planned call',
    () => {
      const code = lines(
        "import { Duration } from 'effect';",
        `export const out = Duration.toMillis(${WIDE});`,
      );
      expect(reportsOf(migrateTimeRule, code)).toStrictEqual(['autoDuration']);
    },
    TIMEOUT_MS,
  );

  it(
    '[WN-16] migrate-time reads it beside a clock mover',
    () => {
      const code = lines(
        "import { TestClock } from 'effect';",
        'const clock = fakeClock({ now: 1 });',
        'export const job = op()(async ({ use }) => {',
        '  await use(TestClock.adjust(1000));',
        `  ${WIDE_FILE}`,
        '});',
      );
      expect(reportsOf(migrateTimeRule, code)).toStrictEqual(['autoClockMover']);
    },
    TIMEOUT_MS,
  );

  it(
    '[WN-17] migrate-concurrency reads it inside a race',
    () => {
      const code = lines(
        "import { Effect } from 'effect';",
        `export const out = Effect.raceAll([${WIDE}]);`,
      );
      expect(reportsOf(migrateConcurrencyRule, code)).toStrictEqual(['autoAny']);
    },
    TIMEOUT_MS,
  );

  it(
    '[WN-18] migrate-resources reads it beside a scoped call',
    () => {
      const code = lines(
        "import { op } from '@better-effect/core';",
        "import { Effect } from 'effect';",
        'export const out = Effect.scoped(job);',
        `export const wide = ${WIDE};`,
      );
      expect(reportsOf(migrateResourcesRule, code)).toStrictEqual(['autoScoped']);
    },
    TIMEOUT_MS,
  );
});
