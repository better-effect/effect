/*
Feature: Rule catalogue
  As a rule author, a CLI user and an agent reading findings
  I want one data table that holds every rule's metadata, message text and preset membership
  So that lint messages, presets and the guide never drift apart

  Scenario: every registered rule has a built catalogue row
    Given the rules exported by the plugin
    Then each one has a row with status built, found by its id or by the name it was renamed from
    And a rule id without a row is unknown to rowOf and messagesOf fails for it

  Scenario: every built row has a registered rule whose messages equal the row text
    Given the built rows
    Then each one belongs to a registered rule, by id or by the old name
    And the meta messages of a rule registered under the row id equal messagesOf for that id

  Scenario: messages say what is wrong and how to fix it
    Given every message of every row
    Then what is non-empty and has no trailing full stop
    And fix starts with an imperative verb
    And messagesOf joins them as what, a full stop, Fix, a colon and the fix text
    And no sentence of 40 characters or more is shared with the upstream test tree

  Scenario: preset membership
    Given the generated presets
    Then every member exists as a built row
    And migrate-from-effect contains every built migrate row, no-effect-import and the CK-05 rules
    And recommended contains no migrate row

  Scenario: renames are recorded
    Given the rename table
    Then error-extends-tagged, no-throw-in-op, migrate-resources-logging and the four voice renames appear as renamedFrom

  Scenario: the plan ids all have a row
    Given the 51 catalogue ids and the rules planned for the router
    Then each has a row

  Scenario: formatting a finding
    Given an error with an autofix, a warning without one, and a package check in package.json at line 0
    Then each is one line in the documented field order
    And a severity outside error and warn is a type error

  Scenario: backlog rows stay out of presets
    Given the rows with status backlog
    Then they are in no generated preset

Unit tests are generated from this BDD description.
*/
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { CATALOGUE, formatFinding, messagesOf, presetMembers, rowOf } from '../src/catalogue.ts';
import type { CatalogueRow, Finding, PresetName } from '../src/catalogue.ts';
import { rules } from '../src/rules/index.ts';

const KINDS: readonly string[] = ['migrate', 'enforce', 'borrowed'];
const SEVERITIES: readonly string[] = ['error', 'warn'];
const NEEDS: readonly string[] = ['syntax', 'syntax-subset', 'types'];
const FIXES: readonly string[] = ['fix', 'suggestion', 'none'];
const ENGINES: readonly string[] = ['L1', 'L2', 'L1+L3'];
const STATUSES: readonly string[] = ['built', 'backlog'];
const PRESETS: readonly PresetName[] = ['recommended', 'strict', 'migrate-from-effect', 'typed'];

/** Heuristic list of imperative verbs a fix sentence may start with. */
const IMPERATIVE_VERBS: readonly string[] = [
  'add',
  'avoid',
  'await',
  'call',
  'change',
  'check',
  'compare',
  'convert',
  'create',
  'declare',
  'delete',
  'drop',
  'extract',
  'fix',
  'give',
  'handle',
  'import',
  'justify',
  'keep',
  'let',
  'list',
  'make',
  'move',
  'name',
  'pass',
  'put',
  'remove',
  'rename',
  'replace',
  'rethrow',
  'return',
  'rewrite',
  'run',
  'spawn',
  'state',
  'switch',
  'throw',
  'update',
  'use',
  'wrap',
  'write',
];

const PLAN_IDS: readonly string[] = [
  'no-floating-op',
  'forward-signal',
  'no-nonexhaustive-tag-switch',
  'unique-tag',
  'no-fail-without-return',
  'no-throw-failure',
  'no-nested-run',
  'no-instanceof-failure',
  'no-tag-class-mismatch',
  'no-tag-on-data',
  'no-ignored-outcome',
  'no-signal-swallow',
  'no-promise-all-in-op',
  'no-ambient-clock',
  'require-using',
  'no-suspicious-duration',
  'no-escaping-lease-value',
  'no-unannotated-factory',
  'no-result-in-factory',
  'no-handle-in-op-body',
  'no-retry-if',
  'no-unfiltered-retry',
  'no-unbounded-repeat',
  'no-unbounded-capacity',
  'no-use-in-stream-callback',
  'no-throwing-parse',
  'no-leaked-secret',
  'no-unlisted-secret',
  'no-dynamic-span-name',
  'no-unmapped-failure',
  'no-leaky-failure-body',
  'no-ambient-deps',
  'no-orphan-promise',
  'require-abandon-after',
  'no-manual-release',
  'no-floating-spawn',
  'no-detached-work',
  'loop-checks-signal',
  'no-empty-catch',
  'no-catch-all-in-op',
  'no-shared-op-state',
  'name-your-ops',
  'no-generator-ops',
  'no-pipe-chains',
  'max-wrapper-depth',
  'suggest-extract',
  'no-platform-duplicate',
  'airlock-transient-safe',
  'no-raw-throwing-call',
  'no-effect-import',
  'no-effect-construct',
];

const ROUTER_IDS: readonly string[] = [
  'explicit-return-type',
  'explicit-scope-exit',
  'no-instant-network-retry',
  'no-duration-string',
  'no-effect-data-shape',
];

const CK05_IDS: readonly string[] = [
  'no-generator-ops',
  'no-pipe-chains',
  'no-duration-string',
  'no-effect-data-shape',
];

const RENAMES: ReadonlyArray<readonly [string, string]> = [
  ['no-tag-class-mismatch', 'error-extends-tagged'],
  ['no-throw-failure', 'no-throw-in-op'],
  ['migrate-resources', 'migrate-resources-logging'],
  ['migrate-logging', 'migrate-resources-logging'],
  ['forward-signal', 'no-dropped-signal'],
  ['require-using', 'no-undisposed-handle'],
  ['no-promise-all-in-op', 'no-promise-all-of-ops'],
  ['no-signal-swallow', 'no-swallowed-abort'],
];

const registeredNames: readonly string[] = Object.keys(rules);

/** Row of a registered rule name: by id, or by the name it was renamed from. */
function rowsOfRegistered(name: string): readonly CatalogueRow[] {
  return CATALOGUE.filter((row) => row.id === name || row.renamedFrom === name);
}

function isRegisteredByRow(row: CatalogueRow): boolean {
  return registeredNames.includes(row.id) || registeredNames.includes(row.renamedFrom ?? '');
}

function firstWord(text: string): string {
  return (text.trim().split(/\s+/)[0] ?? '').toLowerCase();
}

function withFix(base: Finding, what: string, fix: string): Finding {
  return { ...base, what, fix };
}

describe('catalogue rows', () => {
  it('[catalogue] holds rows with valid field values and unique ids', () => {
    expect(CATALOGUE.length).toBeGreaterThan(0);
    const ids = new Set<string>();
    for (const row of CATALOGUE) {
      expect(ids.has(row.id)).toBe(false);
      ids.add(row.id);
      expect(KINDS).toContain(row.kind);
      expect(SEVERITIES).toContain(row.severity);
      expect(NEEDS).toContain(row.needs);
      expect(FIXES).toContain(row.fix);
      expect(ENGINES).toContain(row.engine);
      expect(STATUSES).toContain(row.status);
      expect(row.goal.trim()).not.toBe('');
      expect(row.docRow.trim()).not.toBe('');
      for (const preset of row.presets) expect(PRESETS).toContain(preset);
    }
  });

  it('[catalogue] has a row for each of the 51 plan ids and the router rules', () => {
    expect(PLAN_IDS).toHaveLength(51);
    for (const id of [...PLAN_IDS, ...ROUTER_IDS]) {
      expect(rowOf(id)?.id).toBe(id);
    }
  });

  it('[catalogue] has a row for every migrate rule', () => {
    const migrateIds = CATALOGUE.filter((row) => row.kind === 'migrate').map((row) => row.id);
    for (const id of [
      'migrate-run',
      'migrate-promise-interop',
      'migrate-concurrency',
      'migrate-schedule',
      'migrate-cache',
      'migrate-services',
      'migrate-error-handling',
      'migrate-combinators',
      'migrate-time',
      'migrate-tagged-error',
      'migrate-gen',
      'migrate-resources',
      'migrate-logging',
      'migrate-imports',
      'migrate-pipe',
    ]) {
      expect(migrateIds).toContain(id);
    }
  });

  it('[catalogue] looks up nothing for an unknown id (exceptional)', () => {
    expect(CATALOGUE.length).toBeGreaterThan(0);
    expect(rowOf('no-such-rule-anywhere')).toBeUndefined();
    expect(() => messagesOf('no-such-rule-anywhere')).toThrow(/no-such-rule-anywhere/);
  });
});

describe('catalogue and the registered rules', () => {
  it('[catalogue] every registered rule has a built catalogue row', () => {
    expect(registeredNames.length).toBeGreaterThan(0);
    for (const name of registeredNames) {
      const found = rowsOfRegistered(name);
      expect(found.length).toBeGreaterThan(0);
      for (const row of found) expect(row.status).toBe('built');
    }
  });

  it('[catalogue] every built row has a registered rule', () => {
    const built = CATALOGUE.filter((row) => row.status === 'built');
    expect(built.length).toBeGreaterThan(0);
    for (const row of built) expect(isRegisteredByRow(row)).toBe(true);
  });

  it('[catalogue] meta messages of a registered rule equal messagesOf (drift)', () => {
    let compared = 0;
    for (const name of registeredNames) {
      if (rowOf(name) === undefined) continue;
      const messages = rules[name]?.meta?.messages;
      expect(messages).toEqual(messagesOf(name));
      compared += 1;
    }
    expect(compared).toBeGreaterThan(0);
  });
});

describe('catalogue messages', () => {
  it('[catalogue] every message has a what and an imperative fix', () => {
    let seen = 0;
    for (const row of CATALOGUE) {
      expect(Object.keys(row.messages).length).toBeGreaterThan(0);
      for (const message of Object.values(row.messages)) {
        seen += 1;
        expect(message.what.trim()).not.toBe('');
        expect(message.what.trimEnd().endsWith('.')).toBe(false);
        expect(message.fix.trim()).not.toBe('');
        expect(IMPERATIVE_VERBS).toContain(firstWord(message.fix));
      }
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('[catalogue] messagesOf joins what and fix for every row', () => {
    expect(CATALOGUE.length).toBeGreaterThan(0);
    for (const row of CATALOGUE) {
      const texts = messagesOf(row.id);
      expect(Object.keys(texts).sort()).toEqual(Object.keys(row.messages).sort());
      for (const [messageId, message] of Object.entries(row.messages)) {
        expect(texts[messageId]).toBe(`${message.what}. Fix: ${message.fix}`);
      }
    }
  });

  it('[catalogue] shares no sentence of 40 characters or more with the upstream test tree', async () => {
    const root = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..', '..');
    const script = join(root, 'tools', 'scripts', 'clean-room-check.ts');
    const upstreamRoot = join(
      root,
      'ai-plans',
      'upstream',
      'effect-src',
      'packages',
      'effect',
      'test',
    );
    const loaded: unknown = await import(script);
    const api = loaded as {
      readonly collectLines: (root: string, min: number) => ReadonlyMap<string, unknown>;
      readonly normaliseLine: (line: string) => string;
    };
    expect(typeof api.collectLines).toBe('function');
    const sentences: string[] = [];
    for (const row of CATALOGUE) {
      for (const message of Object.values(row.messages)) {
        sentences.push(api.normaliseLine(message.what), api.normaliseLine(message.fix));
      }
    }
    expect(sentences.length).toBeGreaterThan(0);
    const upstream = existsSync(upstreamRoot) ? api.collectLines(upstreamRoot, 40) : new Map();
    for (const sentence of sentences) {
      if (sentence.length >= 40) expect(upstream.has(sentence)).toBe(false);
    }
  });
});

describe('catalogue presets', () => {
  it('[catalogue] every preset member exists as a built row', () => {
    for (const preset of PRESETS) {
      for (const id of presetMembers(preset)) {
        const row = rowOf(id);
        expect(row?.status).toBe('built');
        expect(row?.presets).toContain(preset);
      }
    }
    expect(presetMembers('recommended').length).toBeGreaterThan(0);
  });

  it('[catalogue] migrate-from-effect contains every built migrate row, no-effect-import and the CK-05 rules', () => {
    const members = presetMembers('migrate-from-effect');
    const builtMigrate = CATALOGUE.filter(
      (row) => row.kind === 'migrate' && row.status === 'built',
    );
    expect(builtMigrate.length).toBeGreaterThan(0);
    for (const row of builtMigrate) expect(members).toContain(row.id);
    for (const id of ['no-effect-import', ...CK05_IDS]) {
      const row = rowOf(id);
      expect(row?.presets).toContain('migrate-from-effect');
      if (row?.status === 'built') expect(members).toContain(id);
    }
  });

  it('[catalogue] recommended contains no migrate row', () => {
    for (const id of presetMembers('recommended')) {
      expect(rowOf(id)?.kind).not.toBe('migrate');
    }
    for (const row of CATALOGUE) {
      if (row.kind === 'migrate') expect(row.presets).not.toContain('recommended');
    }
    expect(presetMembers('recommended').length).toBeGreaterThan(0);
  });

  it('[catalogue] backlog rows have status backlog and are in no generated preset (exceptional)', () => {
    const backlog = CATALOGUE.filter((row) => row.status === 'backlog');
    expect(backlog.length).toBeGreaterThan(0);
    for (const preset of PRESETS) {
      const members = presetMembers(preset);
      for (const row of backlog) expect(members).not.toContain(row.id);
    }
  });
});

describe('catalogue renames', () => {
  for (const [id, oldName] of RENAMES) {
    it(`[catalogue] records ${oldName} as renamedFrom of ${id}`, () => {
      expect(rowOf(id)?.renamedFrom).toBe(oldName);
    });
  }
});

describe('formatFinding', () => {
  const base: Finding = {
    severity: 'error',
    rule: '@better-effect/no-floating-op',
    file: 'src/pay.ts',
    line: 12,
    col: 3,
    what: 'result of use(...) is dropped, so its failure is lost',
    fix: 'put await in front of it',
    autofix: true,
  };

  it('[catalogue] formats an error with an autofix suffix', () => {
    expect(formatFinding(base)).toBe(
      'error @better-effect/no-floating-op src/pay.ts:12:3 result of use(...) is dropped, so its failure is lost | fix: put await in front of it | autofix: be check --fix',
    );
  });

  it('[catalogue] formats a warning without the autofix suffix', () => {
    const warning: Finding = {
      ...withFix(base, 'a number under 50 is passed as milliseconds', 'write the value in ms'),
      severity: 'warn',
      rule: '@better-effect/no-suspicious-duration',
      autofix: false,
    };
    expect(formatFinding(warning)).toBe(
      'warn @better-effect/no-suspicious-duration src/pay.ts:12:3 a number under 50 is passed as milliseconds | fix: write the value in ms',
    );
  });

  it('[catalogue] formats a package check in package.json at line 0 (valid)', () => {
    const packageFinding: Finding = {
      severity: 'error',
      rule: 'publint',
      file: 'package.json',
      line: 0,
      col: 0,
      what: 'exports "./dev" has no "types" condition',
      fix: 'add "types" first in that export block',
      autofix: false,
    };
    expect(formatFinding(packageFinding)).toBe(
      'error publint package.json:0:0 exports "./dev" has no "types" condition | fix: add "types" first in that export block',
    );
  });

  it('[catalogue] rejects a severity outside the union at compile time', () => {
    const invalid: Finding = {
      ...base,
      // @ts-expect-error severity must be "error" or "warn"
      severity: 'info',
    };
    expect(invalid.severity).toBe('info');
    expect(formatFinding({ ...base, severity: 'warn' }).startsWith('warn ')).toBe(true);
  });
});
