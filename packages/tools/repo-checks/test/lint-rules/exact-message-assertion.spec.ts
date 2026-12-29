import { existsSync } from 'node:fs';
import path from 'node:path';
import { assert, describe, expect, it } from '@rstest/core';
import plugin from '../../../../../tools/lint-local/local.plugin.ts';
import { lintRule, reportsOfRule } from './support/local-rule-lint.ts';
import type { Report } from './support/local-rule-lint.ts';

const RULE_NAME = 'exact-message-assertion';
const SPEC = 'packages/sample/test/sample.spec.ts';
const ROOT = path.resolve(import.meta.dirname, '../../../../..');
const MESSAGE_TEXT = [
  'Assert the whole message. A partial match also passes for a wrong message.',
  'Fix: use toBe with the full text.',
  "  expect(error.message).toBe('Unknown option --polish. Use: check [--fix [--yes]]');",
  'Guide: ai-sdlc/responsibilities/red-review/check-the-failure.md',
].join('\n');

function partialAt(code: string, needle: string): Report {
  const index = code.indexOf(needle);
  assert(index >= 0, `the source does not hold ${needle}`);
  const before = code.slice(0, index).split('\n');
  return ['partial', before.length, (before.at(-1) ?? '').length + 1];
}

function expectPartial(code: string, ...needles: readonly string[]): void {
  expect(reportsOfRule(RULE_NAME, code, SPEC), code).toStrictEqual(
    needles.map((needle) => partialAt(code, needle)),
  );
}

function expectSilent(...sources: readonly string[]): void {
  for (const code of sources) {
    expect(reportsOfRule(RULE_NAME, code, SPEC), code).toStrictEqual([]);
  }
}

describe('exact-message-assertion', () => {
  it('[EMA-01] [regression] a message read matched with toContain a plain string or a template without a substitution is reported at its expect call', () => {
    expectPartial("expect(e.message).toContain('Unknown');", 'expect(e.message)');
    expectPartial('expect(e.message).toContain(`Unknown option`);', 'expect(e.message)');
    expectPartial("expect(a?.message).toContain('x');", 'expect(a?.message)');
    expectPartial("expect(a['message']).toContain('x');", "expect(a['message'])");
  });

  it('[EMA-02] [regression] a regex anchored with both ^ and $, with no alternation at the top level, is silent', () => {
    expectSilent(
      'expect(e.message).toMatch(/^Unknown option --x\\.$/);',
      'expect(e.message).toMatch(/^(a|b)$/);',
      'expect(e.message).toMatch(/^[|]$/);',
    );
  });

  it('[EMA-03] [regression] a partial pattern is reported: a bare regex, one-sided anchors, an escaped dollar, the m flag, a top-level alternation and a string argument', () => {
    expectPartial('expect(e.message).toMatch(/Unknown/);', 'expect(e.message)');
    expectPartial('expect(e.message).toMatch(/^a/);', 'expect(e.message)');
    expectPartial('expect(e.message).toMatch(/a$/);', 'expect(e.message)');
    expectPartial('expect(e.message).toMatch(/^a\\$/);', 'expect(e.message)');
    expectPartial('expect(e.message).toMatch(/^a$/m);', 'expect(e.message)');
    expectPartial('expect(e.message).toMatch(/^a|b$/);', 'expect(e.message)');
    expectPartial("expect(e.message).toMatch('x');", 'expect(e.message)');
  });

  it('[EMA-04] [regression] an expect on a value that is not a message read is silent, whatever the matcher', () => {
    expectSilent(
      "expect(list).toContain('a');",
      "expect(a.kind === 'failure' && a.error.message).toContain('x');",
    );
  });

  it('[EMA-05] [regression] the shapes that assert an absence, an exact value or a variable are silent', () => {
    expectSilent(
      "expect(e.message).not.toContain('x');",
      "expect(e.message).toBe('x');",
      'expect(e.message).toContain(fragment);',
      'expect(e.message).toContain(`x${y}`);',
      'expect(e.message).toMatch(pattern);',
      "expect(e.message, 'why').toContain('x');",
    );
  });

  it('[EMA-06] [regression] a file whose name does not end in .spec.ts is silent, also for a partial message assertion', () => {
    expect(
      reportsOfRule(
        RULE_NAME,
        "expect(e.message).toContain('x');",
        'packages/sample/src/sample.ts',
      ),
    ).toStrictEqual([]);
  });

  it('[EMA-07] [regression] the local plugin registers exact-message-assertion and the rule reports through it', () => {
    expect(Object.keys(plugin.rules)).toContain(RULE_NAME);
    expect(reportsOfRule(RULE_NAME, "expect(e.message).toContain('x');", SPEC)).toHaveLength(1);
  });

  it('[EMA-08] [regression] hostile calls with no argument, a spread argument or no matcher argument do not throw, and a one-character regex is reported', () => {
    expect(() => reportsOfRule(RULE_NAME, 'expect();', SPEC)).not.toThrow();
    expect(() => reportsOfRule(RULE_NAME, "expect(...a).toContain('x');", SPEC)).not.toThrow();
    expect(() => reportsOfRule(RULE_NAME, 'expect(e.message).toContain();', SPEC)).not.toThrow();
    expectSilent('expect();', "expect(...a).toContain('x');", 'expect(e.message).toContain();');
    expectPartial('expect(e.message).toMatch(/^/);', 'expect(e.message)');
  });

  it('[EMA-09] [regression] the one message of the rule is the four-line text, character for character, and its guide path exists', () => {
    const found = lintRule(RULE_NAME, "expect(e.message).toContain('x');", SPEC);
    expect(found).toHaveLength(1);
    expect(found[0]?.message).toBe(MESSAGE_TEXT);
    expect(
      existsSync(path.resolve(ROOT, 'ai-sdlc/responsibilities/red-review/check-the-failure.md')),
    ).toBe(true);
  });

  it('[EMA-10] [regression] one line of a message and the joined lines of a message are reported', () => {
    expectPartial("expect(p.message[0]).toContain('How');", 'expect(p.message[0])');
    expectPartial("expect(all[0]?.message[0]).toContain('How');", 'expect(all[0]?.message[0])');
    expectPartial("expect(p.message?.[1]).toMatch('How');", 'expect(p.message?.[1])');
    expectPartial('expect(p.message.at(-1)).toMatch(/How/);', 'expect(p.message.at(-1))');
    expectPartial("expect(p.message.join(' ')).toContain('How');", "expect(p.message.join(' '))");
    expectPartial("expect(p?.message?.join('')).toContain('How');", "expect(p?.message?.join(''))");
    expectPartial("expect((p?.message)[0]).toContain('How');", 'expect((p?.message)[0])');
  });

  it('[EMA-11] [regression] the goal of a lint row is a text, so a partial assertion of it is reported', () => {
    expectPartial("expect(row?.goal).toContain('`airlockSync`');", 'expect(row?.goal)');
    expectPartial("expect(row['goal']).toMatch(/border/);", "expect(row['goal'])");
  });

  it('[EMA-12] [regression] whole asserts of these reads, and an index or a join of another value, are silent', () => {
    expectSilent(
      "expect(p.message).toStrictEqual(['How to fix it', 'Use op.']);",
      "expect(p.message[0]).toBe('How to fix it');",
      "expect(p.message.join(' ')).toMatch(/^How to fix it$/);",
      "expect(row?.goal).toBe('Only a border folder holds an airlock.');",
      "expect(outcome.lines.join('\\n')).toContain('usage');",
      "expect(lines[0]).toContain('usage');",
      "expect(goal).toContain('usage');",
      "expect(p.message[key]).toContain('usage');",
      "expect(p.message.split(' ')).toContain('usage');",
      "expect(p.goal[0]).toContain('usage');",
      "expect(read(p.message)).toContain('usage');",
      "expect(p.message[0].code).toContain('usage');",
    );
  });
});
