import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { CATALOGUE, messagesOf, rowOf } from '../src/catalogue.ts';
import type { CatalogueRow } from '../src/catalogue.ts';
import { borrowed } from '../src/presets.ts';
import { rules } from '../src/rules/index.ts';
import {
  DOC_ROWS,
  ENGINES,
  FIXES,
  H7_IDS,
  IMPERATIVE_VERBS,
  KINDS,
  NEEDS,
  PLAN_IDS,
  PRESETS,
  ROUTER_IDS,
  SEVERITIES,
  STATUSES,
  registeredNames,
} from './support/catalogue-constants.ts';
import {
  MIN_SENTENCE_LENGTH,
  normaliseSentence,
  sentencesUnder,
} from './support/upstream-sentences.ts';

function rowsOfRegistered(name: string): readonly CatalogueRow[] {
  return CATALOGUE.filter((row) => row.id === name || row.renamedFrom === name);
}

function isRegisteredByRow(row: CatalogueRow): boolean {
  return registeredNames.includes(row.id) || registeredNames.includes(row.renamedFrom ?? '');
}

function firstWord(text: string): string {
  return (text.trim().split(/\s+/)[0] ?? '').toLowerCase();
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

  it('[TS-25] the no-traced-single-op row holds the fields and the message pair of row 61', () => {
    const row = rowOf('no-traced-single-op');
    expect(row).toMatchObject({
      id: 'no-traced-single-op',
      severity: 'warn',
      needs: 'syntax',
      fix: 'fix',
      engine: 'L1',
      docRow: 'lint-and-tooling-plan §3.2d #61',
      status: 'built',
    });
    expect(row?.messages['tracedSingleOp']).toStrictEqual({
      what: '`withSpan` wraps one named op, which already makes its own span, so the trace shows the same work twice',
      fix: 'remove `withSpan`; the op name already gives you a span',
    });
  });

  it('[TS-26][regression] the no-hand-rolled-retry row holds the fields and the two message pairs', () => {
    const row = rowOf('no-hand-rolled-retry');
    expect(row).toMatchObject({
      id: 'no-hand-rolled-retry',
      severity: 'warn',
      needs: 'syntax',
      fix: 'none',
      engine: 'L1',
      docRow: 'issue #3119',
      status: 'built',
    });
    expect(row?.messages['handRolledRetry']).toStrictEqual({
      what: 'A loop that runs a call again after it fails is a retry written by hand, so it has no limit on wait, no filter and no abort',
      fix: 'Use `retry(op, { times: 3, retryOnError })` from `@better-effect/schedule`',
    });
    expect(row?.messages['handRolledSleep']).toStrictEqual({
      what: 'A wait written by hand (`Atomics.wait`, a busy loop on the clock or `new Promise` around `setTimeout`) blocks the thread or ignores the abort signal',
      fix: 'Use `await sleep(250)` from the op context: `async ({ sleep }) => { await sleep(250); }`',
    });
  });

  it('[catalogue] has a row for each of the 54 plan ids, the router rules and the flagged rules', () => {
    expect(PLAN_IDS).toHaveLength(54);
    for (const id of [...PLAN_IDS, ...ROUTER_IDS, ...H7_IDS]) {
      expect(rowOf(id)?.id).toBe(id);
    }
  });

  it('[DL-58] [G8-EA-07] counts 59 plan ids and has no explicit-concurrency row', () => {
    const counted = [...PLAN_IDS, ...H7_IDS];
    expect(counted).toHaveLength(59);
    for (const id of counted) expect(rowOf(id)?.id, id).toBe(id);
    expect(rowOf('explicit-concurrency')).toBeUndefined();
  });

  it('[docRow] every touched row cites the plan section and row number', () => {
    for (const [id, doc] of Object.entries(DOC_ROWS)) expect(rowOf(id)?.docRow, id).toBe(doc);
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
      'migrate-schema',
      'migrate-imports',
      'migrate-pipe',
    ]) {
      expect(migrateIds).toContain(id);
    }
  });

  it('[catalogue] looks up nothing for an unknown id (exceptional)', () => {
    expect(CATALOGUE.length).toBeGreaterThan(0);
    expect(rowOf('no-such-rule-anywhere')).toBeUndefined();
    expect(messagesOf('no-such-rule-anywhere')).toStrictEqual({});
  });

  it('[Q22] the dropped no-effect-construct is unknown to rowOf and messagesOf (exceptional)', () => {
    expect(rowOf('no-effect-construct')).toBeUndefined();
    expect(messagesOf('no-effect-construct')).toStrictEqual({});
  });
});

describe('catalogue and the registered rules', () => {
  it('[catalogue][regression] every rule of the plugin has a row with messages', () => {
    for (const name of registeredNames) {
      const found = rowsOfRegistered(name);
      expect(found.length, name).toBeGreaterThan(0);
      for (const row of found) {
        expect(Object.keys(row.messages).length, row.id).toBeGreaterThan(0);
        expect(Object.keys(messagesOf(row.id)), row.id).toStrictEqual(Object.keys(row.messages));
      }
    }
  });

  it('[catalogue] every registered rule has a built catalogue row', () => {
    expect(registeredNames.length).toBeGreaterThan(0);
    for (const name of registeredNames) {
      const found = rowsOfRegistered(name);
      expect(found.length).toBeGreaterThan(0);
      for (const row of found) expect(row.status).toBe('built');
    }
  });

  it('[catalogue] every built row that is not borrowed has a registered rule', () => {
    const built = CATALOGUE.filter((row) => row.status === 'built' && row.kind !== 'borrowed');
    expect(built.length).toBeGreaterThan(0);
    for (const row of built) expect(isRegisteredByRow(row)).toBe(true);
  });

  it('[catalogue] every built borrowed row with a user preset has its third-party id in borrowed.recommended or borrowed.typed', () => {
    const lists: Readonly<Record<string, readonly { readonly id: string }[] | undefined>> = {
      ...borrowed,
    };
    const listed = new Set(
      [...(lists['recommended'] ?? []), ...(lists['typed'] ?? [])].map((rule) => rule.id),
    );
    const builtBorrowed = CATALOGUE.filter(
      (row) => row.kind === 'borrowed' && row.status === 'built',
    );
    expect(builtBorrowed.map((row) => row.id).toSorted()).toStrictEqual([
      'await-thenable',
      'consistent-type-assertions',
      'consistent-type-imports',
      'no-async-promise-executor',
      'no-empty',
      'no-eval',
      'no-floating-promises',
      'no-implied-eval',
      'no-misused-promises',
      'no-namespace',
      'no-new-func',
      'no-promise-executor-return',
      'no-unsafe-finally',
      'no-unsafe-type-assertion',
      'only-throw-error',
      'prefer-promise-reject-errors',
      'preserve-caught-error',
      'return-await',
      'switch-exhaustiveness-check',
      'use-unknown-in-catch-callback-variable',
    ]);
    const CORE_IDS: ReadonlySet<string> = new Set([
      'no-async-promise-executor',
      'no-empty',
      'no-eval',
      'no-new-func',
      'no-promise-executor-return',
      'no-unsafe-finally',
      'preserve-caught-error',
    ]);
    const thirdPartyId = (id: string): string =>
      CORE_IDS.has(id) ? id : `@typescript-eslint/${id}`;
    for (const row of builtBorrowed.filter((candidate) => candidate.presets.length > 0)) {
      expect(listed.has(thirdPartyId(row.id)), row.id).toBe(true);
    }
  });

  it('[catalogue] meta messages of a registered rule equal messagesOf (drift)', () => {
    let compared = 0;
    for (const name of registeredNames) {
      if (rowOf(name) === undefined) continue;
      const messages = rules[name]?.meta?.messages;
      expect(messages).toStrictEqual(messagesOf(name));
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
      expect(Object.keys(texts).toSorted()).toStrictEqual(Object.keys(row.messages).toSorted());
      for (const [messageId, message] of Object.entries(row.messages)) {
        expect(texts[messageId]).toBe(`${message.what}. Fix: ${message.fix}`);
      }
    }
  });

  it('[catalogue][regression] shares no sentence of 40 characters or more with the upstream test tree', () => {
    const root = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..', '..');
    const upstreamRoot = join(
      root,
      'ai-plans',
      'upstream',
      'effect-src',
      'packages',
      'effect',
      'test',
    );
    const sentences: string[] = [];
    for (const row of CATALOGUE) {
      for (const message of Object.values(row.messages)) {
        sentences.push(normaliseSentence(message.what), normaliseSentence(message.fix));
      }
    }
    expect(sentences.length).toBeGreaterThan(0);
    const upstream = existsSync(upstreamRoot) ? sentencesUnder(upstreamRoot) : new Set<string>();
    const shared = sentences.filter(
      (sentence) => sentence.length >= MIN_SENTENCE_LENGTH && upstream.has(sentence),
    );
    expect(shared).toEqual([]);
  });
});
