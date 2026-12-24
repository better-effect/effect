import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { DEFAULT_TUNING, holdPolicyOf, isoOf, startedHold } from '@better-effect/zf-model';
import type { HoldCause, HoldRecord, HoldScope } from '@better-effect/zf-model';
import { parseStartLine, startLine } from '@better-effect/zf-process-rules';
import { holdsOf } from '@better-effect/zf-state';
import { SAMPLE_TIME, fakeLog, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { escalationPending, escalationText, holdEvent, startNotesOf } from '../src/hold-report.ts';
import { build, drive } from './support/drive.ts';
import type { Driven } from './support/drive.ts';
import { done } from './support/quiet-steps.ts';

const NOW = SAMPLE_TIME;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const ESCALATE = 4 * HOUR;

function seeded(scope: HoldScope, cause: HoldCause, patch: Partial<HoldRecord> = {}): HoldRecord {
  const [made] = startedHold([], {
    scope,
    cause,
    evidence: 'the token was refused',
    now: NOW,
    policy: holdPolicyOf(DEFAULT_TUNING.breakers, scope, cause),
  });
  if (made === undefined) return panic(new Error('no record'));
  return { ...made, ...patch };
}

function dueOld(hours: number, patch: Partial<HoldRecord> = {}): HoldRecord {
  return seeded('runner', 'credentials', {
    since: isoOf(NOW - hours * HOUR),
    nextProbeAt: isoOf(NOW - MINUTE),
    ...patch,
  });
}

async function stopped(driven: Driven): Promise<void> {
  driven.parts.signals.send('SIGINT');
  driven.parts.signals.send('SIGINT');
  await driven.until(() => driven.end() !== undefined);
}

function labelsOf(driven: Driven): readonly string[] {
  return driven.parts.core.calls
    .filter((call) => call.method === 'label')
    .map((call) => JSON.stringify(call.args));
}

interface Posts {
  readonly texts: string[];
  readonly step: (input: {
    readonly record: HoldRecord;
    readonly now: number;
  }) => ReturnType<typeof done<boolean>>;
}

function posting(result: () => boolean): Posts {
  const texts: string[] = [];
  return {
    texts,
    step: (input) => {
      texts.push(escalationText(input.record, input.now));
      return done(result());
    },
  };
}

const FAILING = (): ReturnType<typeof done<{ kind: 'failed'; evidence: string }>> =>
  done({ kind: 'failed', evidence: 'still refused' });

describe('hold reports: unit tests generated from this BDD description: Given holds of the runner, a vendor and a slot, When a hold starts, lifts, lasts four hours or the START line is written, Then the console names the hold with its cause, evidence and next try, the terminal label says held or parked with the cause, the START line carries at most five held words and the clone notes, and one NEEDS-HUMAN comment is posted for a hold that lasts four hours, once a day at most, and is retried when the post fails', () => {
  it('[ADHD-100] a hold start says its scope, cause, evidence and next try to the console (valid)', () => {
    const log = fakeLog();
    holdEvent(log, 'hold-start', seeded('runner', 'credentials'));
    expect(log.said).toHaveLength(1);
    expect(log.said[0]).toMatch(
      /^contribute: held \(runner credentials\): the token was refused\. Next try at \d\d:\d\d\.$/u,
    );
    expect(log.events[0]?.event).toBe('hold-start');
  });

  it('[ADHD-101] a lifted hold says how long it lasted, and a probe says nothing to the console (valid)', () => {
    const log = fakeLog();
    const record = seeded('vendor:claude', 'provider-limited');
    holdEvent(log, 'hold-lifted', record, { minutes: 42 });
    holdEvent(log, 'hold-probe', record, { kind: 'failed' });
    expect(log.said).toStrictEqual([
      'contribute: hold lifted (vendor:claude provider-limited) after 42 minutes.',
    ]);
    expect(log.events).toHaveLength(2);
  });

  it('[ADHD-102] every terminal shows held: and the cause while the runner is held (valid)', async () => {
    const parts = build(
      {},
      sampleState({ holds: [dueOld(0, { nextProbeAt: isoOf(NOW + HOUR) })] }),
    );
    const driven = drive(parts);
    await driven.until(() => false, 3);
    expect(labelsOf(driven).some((text) => text.includes('held: credentials'))).toBe(true);
    await stopped(driven);
  });

  it('[ADHD-103] a vendor hold labels the slots of that harness only (exceptional)', async () => {
    const claude = sampleSlot({ slot: 'mbp-worker-1', harness: 'claude' });
    const other = sampleSlot({ slot: 'mbp-worker-2', harness: 'codex' });
    const hold = seeded('vendor:claude', 'provider-limited', {
      nextProbeAt: isoOf(NOW + HOUR),
    });
    const parts = build({}, sampleState({ slots: [claude, other], holds: [hold] }));
    const driven = drive(parts);
    await driven.until(() => false, 3);
    const labels = labelsOf(driven);
    expect(labels.filter((text) => text.includes('held: provider-limited'))).toHaveLength(1);
    await stopped(driven);
  });

  it('[ADHD-104] the START line carries at most five held words and the clone notes (valid)', () => {
    const holds = [
      seeded('runner', 'credentials'),
      seeded('vendor:claude', 'provider-limited'),
      seeded('vendor:codex', 'provider-limited'),
      seeded('slot:a', 'model-failures'),
      seeded('slot:b', 'model-failures'),
      seeded('slot:c', 'model-failures'),
    ];
    const notes = startNotesOf({
      holds,
      dirty: 'a.ts\nb.ts',
      newerSelf: true,
      healFailed: 'a.ts',
    });
    expect(notes.filter((note) => note.startsWith('held='))).toHaveLength(5);
    expect(notes.slice(-3)).toStrictEqual(['dirty-main=2', 'newer-self=yes', 'heal-failed=1']);
    expect(notes[0]).toBe(
      `held=runner:credentials@${holds[0]?.since ?? ''}>next${holds[0]?.nextProbeAt ?? ''}`,
    );
    expect(startNotesOf({ holds: [], dirty: '', newerSelf: false, healFailed: '' })).toStrictEqual(
      [],
    );
  });

  it('[ADHD-105] a START line with notes is still parsed by the reader (valid)', () => {
    const line = startLine({
      at: '2026-12-01T10:00:00Z',
      startId: 's1',
      login: 'octo',
      machine: 'mbp',
      prefix: 'mbp',
      slots: [{ slot: 'mbp-worker-1', harness: 'claude', model: 'm', suffix: '' }],
      beat: '2026-12-01T10:05:00Z',
      notes: ['held=runner:credentials@x>nexty', 'dirty-main=2'],
    });
    expect(line.endsWith('held=runner:credentials@x>nexty dirty-main=2')).toBe(true);
    expect(parseStartLine(line)).toMatchObject({ startId: 's1', beat: '2026-12-01T10:05:00Z' });
  });

  it('[ADHD-106] a hold of four hours posts one NEEDS-HUMAN comment and records the time (valid)', async () => {
    const posts = posting(() => true);
    const parts = build(
      { probeHold: FAILING, postHoldEscalation: posts.step },
      sampleState({ holds: [dueOld(5)] }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => holdsOf(parts.cell.get())[0]?.escalatedAt !== null, 8)).toBe(
      true,
    );
    await driven.until(() => false, 6);
    expect(posts.texts).toHaveLength(1);
    expect(posts.texts[0]?.split('\n')[0]).toBe('NEEDS-HUMAN hold runner credentials');
    expect(parts.log.events.map((event) => event.event)).toContain('hold-escalated');
    await stopped(driven);
  });

  it('[ADHD-107] a hold younger than four hours posts nothing (invalid)', async () => {
    const posts = posting(() => true);
    const parts = build(
      { probeHold: FAILING, postHoldEscalation: posts.step },
      sampleState({ holds: [dueOld(3)] }),
    );
    const driven = drive(parts);
    await driven.until(() => false, 6);
    expect(posts.texts).toHaveLength(0);
    expect(holdsOf(parts.cell.get())[0]?.escalatedAt).toBeNull();
    await stopped(driven);
  });

  it('[ADHD-108] a post that fails leaves escalatedAt empty and is tried at the next due step (exceptional)', async () => {
    let works = false;
    const posts = posting(() => works);
    const parts = build(
      { probeHold: FAILING, postHoldEscalation: posts.step },
      sampleState({ holds: [dueOld(5)] }),
    );
    const driven = drive(parts);
    await driven.until(() => posts.texts.length > 0, 6);
    expect(holdsOf(parts.cell.get())[0]?.escalatedAt).toBeNull();
    expect(parts.log.events.map((event) => event.event)).toContain('hold-escalation-unposted');
    works = true;
    expect(await driven.until(() => holdsOf(parts.cell.get())[0]?.escalatedAt !== null, 400)).toBe(
      true,
    );
    await stopped(driven);
  });

  it('[ADHD-109] a posted escalation repeats only after a day, and the text is bounded (valid)', () => {
    const posted = dueOld(5, { escalatedAt: isoOf(NOW - HOUR) });
    expect(escalationPending(posted, NOW, ESCALATE)).toBe(false);
    expect(
      escalationPending({ ...posted, escalatedAt: isoOf(NOW - 25 * HOUR) }, NOW, ESCALATE),
    ).toBe(true);
    expect(escalationPending(dueOld(1), NOW, ESCALATE)).toBe(false);
    const long = escalationText(dueOld(5, { evidence: 'x'.repeat(2000) }), NOW);
    expect(long.length).toBeLessThan(700);
  });
});
