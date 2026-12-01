/*
Feature: Every fixable migrate report resolves to a MAPPING row (T-1293)
  As the upgrade report
  I want each automatic rewrite site of every migrate rule to carry a mapping key
  So that no applied rewrite is filed under the `unmapped` group

  Background:
    Given the shortest source text of every migrate message id, taken from the rule's own spec
    And the key lookup of the CLI codemod: the `Module.member` text where the rule reports, else MESSAGE_KEYS
    And a key counts only when it is the key of a MAPPING row

  Scenario: every fixable report resolves
    Given each source text linted with its migrate rule
    When a report carries a fix
    Then its site key resolves to a MAPPING row
    Unless the rule and message id sit on the dated KNOWN_GAPS list

  Scenario: the corpus covers every automatic message
    Given the migrate rows of the catalogue
    Then every message id that starts with `auto` has a source text in the corpus
    And every corpus entry names a catalogue message

  Scenario: a gap that is fixed leaves the list
    Given a KNOWN_GAPS entry
    When its reports now resolve
    Then the guard fails and asks for the entry to be removed

  Scenario: a gap names the task that fixes it
    Given a KNOWN_GAPS entry
    Then it names a task id and a catalogue message that reports with a fix

  Scenario: an unmapped site is not resolved
    Given a report on `Fx.mapError(x, f)` with no message key
    Then the lookup gives no key
    And a message key that names no MAPPING row gives no key either

  Scenario: a message that wins over its source text is keyed by the message (T-1415)
    Given a report of `migrate-run/autoRunProvide` on `Effect.provide(p, deps)`
    When the key is looked up
    Then the key of the message is taken, not the key of the source text
    And a message outside MESSAGE_KEY_WINS still takes the key of the source text

  Scenario: a report without a fix is out of scope
    Given a fallback message that only reports
    Then the guard does not look at its key

Unit tests below are generated from this BDD description.
*/
import { eslintCompatPlugin } from '@oxlint/plugins';
import { Linter } from 'eslint';
import type { Rule } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from '@rstest/core';
import { CATALOGUE } from '../src/catalogue.ts';
import { MAPPING } from '../src/mapping.ts';
import { MESSAGE_KEYS, MESSAGE_KEY_WINS } from '../src/mapping/site-keys.ts';
import { plugin } from '../src/presets.ts';
import { SITE_CASES } from './support/site-cases.ts';
import type { SiteCase } from './support/site-cases.ts';

/** A report site known to resolve to no MAPPING row, with the task that closes it. */
interface KnownGap {
  readonly site: `${string}/${string}`;
  readonly since: string;
  readonly fixedBy: string;
}

/**
 * Sites whose fixable reports resolve to no mapping row today. Keep it short: an entry is removed in the pull request
 * that fixes it (the stale-entry test below fails until it is).
 */
const KNOWN_GAPS: readonly KnownGap[] = [];

const ROW_KEYS: ReadonlySet<string> = new Set(MAPPING.map((entry) => entry.key));

/** Matches the `Module.member` an expression starts with (same pattern as the CLI codemod). */
const LEADING_MEMBER = /^([A-Za-z_$][\w$]*)\.([A-Za-z_$][\w$]*)/;

/** A report as the key lookup sees it. */
interface Site {
  readonly rule: string;
  readonly messageId: string;
  readonly line: number;
  readonly column: number;
  readonly hasFix: boolean;
}

function offsetOf(text: string, line: number, column: number): number {
  return text
    .split('\n')
    .slice(0, line - 1)
    .reduce((sum, row) => sum + row.length + 1, column - 1);
}

/** The `Module.member` at the report location when it is the key of a MAPPING row. */
function keyFromSource(text: string, site: Site): string | undefined {
  const start = offsetOf(text, site.line, site.column);
  const match = LEADING_MEMBER.exec(text.slice(start, start + 120));
  const key = match === null ? undefined : `${match[1] ?? ''}.${match[2] ?? ''}`;
  return key !== undefined && ROW_KEYS.has(key) ? key : undefined;
}

/** Mapping key of a site: the key of its message where the message wins, else the member at its location, else the key of its message; `undefined` when no row is behind it. */
function resolveKey(
  text: string,
  site: Site,
  messageKeys: Readonly<Record<string, string>>,
): string | undefined {
  const id = `${site.rule}/${site.messageId}`;
  const viaMessage = messageKeys[id];
  const messageRow = viaMessage !== undefined && ROW_KEYS.has(viaMessage) ? viaMessage : undefined;
  if (MESSAGE_KEY_WINS.has(id)) return messageRow;
  return keyFromSource(text, site) ?? messageRow;
}

function sitesOf(entry: SiteCase): readonly Site[] {
  const rule = plugin.rules[entry.rule];
  if (rule === undefined) throw new Error(`no rule ${entry.rule}`);
  const compat = eslintCompatPlugin({
    meta: { name: 'better-effect-lint-site-keys' },
    rules: { [entry.rule]: rule },
  });
  const eslintRule = compat.rules[entry.rule] as unknown as Rule.RuleModule;
  const messages = new Linter().verify(
    entry.code,
    [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tseslint.parser },
        plugins: { h: { rules: { [entry.rule]: eslintRule } } },
        rules: { [`h/${entry.rule}`]: ['error', ...(entry.options ?? [])] },
      },
    ],
    entry.filename ?? 'src/sample.ts',
  );
  return messages.flatMap((message) =>
    message.messageId === undefined
      ? []
      : [
          {
            rule: entry.rule,
            messageId: message.messageId,
            line: message.line,
            column: message.column,
            hasFix: message.fix !== undefined,
          },
        ],
  );
}

/** Fixable sites without a key, as `<rule>/<messageId>` (all corpus entries, de-duplicated). */
function unresolvedSites(
  messageKeys: Readonly<Record<string, string>>,
  corpus: readonly SiteCase[],
): readonly string[] {
  const found = new Set<string>();
  for (const entry of corpus) {
    for (const site of sitesOf(entry)) {
      if (site.hasFix && resolveKey(entry.code, site, messageKeys) === undefined) {
        found.add(`${site.rule}/${site.messageId}`);
      }
    }
  }
  return [...found].sort();
}

const GAP_SITES: ReadonlySet<string> = new Set(KNOWN_GAPS.map((gap) => gap.site));
const unresolved = unresolvedSites(MESSAGE_KEYS, SITE_CASES);

describe('site-key guard (T-1293)', () => {
  it('[site-key-guard] every fixable migrate report resolves to a MAPPING row, known gaps aside', () => {
    expect(unresolved.filter((site) => !GAP_SITES.has(site))).toEqual([]);
  });

  it('[site-key-guard] a known gap that now resolves is removed from the list', () => {
    expect(KNOWN_GAPS.map((gap) => gap.site).filter((site) => !unresolved.includes(site))).toEqual(
      [],
    );
  });

  it('[site-key-guard] every known gap names a task, a date and a catalogue message', () => {
    const messages = new Set(
      CATALOGUE.flatMap((row) => Object.keys(row.messages).map((id) => `${row.id}/${id}`)),
    );
    for (const gap of KNOWN_GAPS) {
      expect(gap.fixedBy).toMatch(/^T-\d+/);
      expect(gap.since).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(messages.has(gap.site)).toBe(true);
    }
  });

  it('[site-key-guard] the corpus covers every automatic migrate message and names only catalogue messages', () => {
    const messages = CATALOGUE.filter((row) => row.id.startsWith('migrate-')).flatMap((row) =>
      Object.keys(row.messages).map((id) => `${row.id}/${id}`),
    );
    const corpus = new Set(SITE_CASES.map((entry) => `${entry.rule}/${entry.messageId}`));
    expect(
      messages.filter((id) => id.split('/')[1]?.startsWith('auto') === true && !corpus.has(id)),
    ).toEqual([]);
    expect([...corpus].filter((id) => !messages.includes(id))).toEqual([]);
  });

  it('[site-key-guard] the guard sees a gap when a message key is missing', () => {
    const without = Object.fromEntries(
      Object.entries(MESSAGE_KEYS).filter(([id]) => id !== 'migrate-pipe/autoPipe'),
    );
    const memo = SITE_CASES.filter((entry) => entry.messageId === 'autoPipe');
    expect(memo.length).toBeGreaterThan(0);
    expect(unresolvedSites(MESSAGE_KEYS, memo)).toEqual([]);
    expect(unresolvedSites(without, memo)).toEqual(['migrate-pipe/autoPipe']);
  });

  it('[site-key-guard] a message key that names no MAPPING row gives no key', () => {
    const site: Site = {
      rule: 'migrate-cache',
      messageId: 'autoCacheMember',
      line: 1,
      column: 1,
      hasFix: true,
    };
    expect(resolveKey('c.clear();', site, { 'migrate-cache/autoCacheMember': 'Cache.nope' })).toBe(
      undefined,
    );
    expect(resolveKey('Cache.get(c, k);', site, {})).toBe('Cache.get');
    expect(resolveKey('', site, {})).toBe(undefined);
  });

  it('[site-key-guard] a message that wins over its source text is keyed by the message (T-1415)', () => {
    const site: Site = {
      rule: 'migrate-run',
      messageId: 'autoRunProvide',
      line: 1,
      column: 1,
      hasFix: true,
    };
    const winning = MESSAGE_KEYS['migrate-run/autoRunProvide'];
    expect(winning).not.toBe('Effect.provide');
    expect(resolveKey('Effect.provide(p, deps);', site, MESSAGE_KEYS)).toBe(winning);
    const other: Site = { ...site, messageId: 'autoRun' };
    expect(resolveKey('Effect.provide(p, deps);', other, MESSAGE_KEYS)).toBe('Effect.provide');
  });

  it('[site-key-guard] a report without a fix is not looked at', () => {
    const fallbacks = SITE_CASES.filter((entry) => entry.messageId === 'fallbackTtl');
    expect(fallbacks.length).toBeGreaterThan(0);
    expect(unresolvedSites({}, fallbacks)).toEqual([]);
  });
});
