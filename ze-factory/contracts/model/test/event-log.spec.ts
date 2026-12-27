import { describe, expect, it } from '@rstest/core';
import { decodeEvent, eventDetails, EVENT_VERSION, eventProblems } from '../src/event-log.ts';

const AT = '2026-12-24T22:02:00.000Z';
const STARTED = Object.freeze({
  at: AT,
  v: EVENT_VERSION,
  slot: 'w1',
  runId: 'o/m/w1@20261224T213524Z',
  issue: 7,
  state: 'green',
  event: 'heavy-started',
  detail: Object.freeze({
    job: 'a-1-1',
    label: 'x.log',
    kind: 'gate',
    group: 'long',
    waitMs: 5,
    lane: 0,
    passed: 0,
  }),
});

describe('event log schema: unit tests generated from this BDD description: Given a line of the event log, When it is checked, Then a line of the current version must have a time, a name and the detail fields of its event, a line of an old version needs only the time and the name, and an event with no detail schema is free; When it is decoded, Then a line with no time or no name is undefined and a field of a wrong type is left out', () => {
  it('[EVL-01] a full line of the current version has no problem and decodes to the same fields (valid)', () => {
    expect(eventProblems(STARTED)).toStrictEqual([]);
    expect(decodeEvent(STARTED)).toStrictEqual(STARTED);
  });

  it('[EVL-02] an old line with a detail that misses the new fields has no problem, and the same line of the current version has them all told (valid, invalid)', () => {
    const old = { at: AT, slot: 'w1', event: 'heavy-started', detail: { waitMs: 5, lane: 0 } };
    expect(eventProblems(old)).toStrictEqual([]);
    expect(eventProblems({ ...old, v: EVENT_VERSION })).toStrictEqual([
      'heavy-started detail #: missing required property job',
      'heavy-started detail #: missing required property label',
      'heavy-started detail #: missing required property kind',
      'heavy-started detail #: missing required property group',
      'heavy-started detail #: missing required property passed',
    ]);
  });

  it('[EVL-03] an event with no detail schema takes any detail, and a structured event with no detail is a problem (valid, invalid)', () => {
    expect(
      eventProblems({ at: AT, v: EVENT_VERSION, event: 'new-name', detail: { x: 1 } }),
    ).toStrictEqual([]);
    expect(eventProblems({ at: AT, v: EVENT_VERSION, event: 'op-times' })).toStrictEqual([
      'op-times detail #: expected type object',
    ]);
    expect(Object.keys(eventDetails())).toContain('run-ended');
  });

  it('[EVL-06] an event of the open decisions with no slot needs its counts, its issues and its vendors (valid, invalid)', () => {
    const detail = { open: 2, unstaffed: 1, issues: [7], vendors: { gpt: { 'asker vendor': 1 } } };
    const line = { at: AT, v: EVENT_VERSION, event: 'decide-unstaffed', detail };
    expect(eventProblems(line)).toStrictEqual([]);
    expect(eventProblems({ ...line, detail: { ...detail, issues: ['7'] } })).toHaveLength(1);
    expect(eventProblems({ ...line, detail: { open: 2 } })).toHaveLength(3);
  });

  it('[EVL-07] a stall event needs its counts and a list of roots with an issue, a code and a count, and a moving event needs its two counts (valid, invalid)', () => {
    const detail = {
      minutes: 12,
      maxRuns: 2,
      openPrs: 72,
      limit: 15,
      issues: 1,
      reasons: { 'blocker-no-stage': 1 },
      rootCount: 1,
      roots: [{ issue: 9, code: 'no-stage', holds: 1 }],
    };
    const stalled = { at: AT, v: EVENT_VERSION, event: 'flow-stalled', detail };
    expect(eventProblems(stalled)).toStrictEqual([]);
    expect(
      eventProblems({ ...stalled, detail: { ...detail, roots: [{ issue: 9 }] } }),
    ).toHaveLength(2);
    const moving = { at: AT, v: EVENT_VERSION, event: 'flow-moving' };
    expect(eventProblems({ ...moving, detail: { minutes: 12, slots: 1 } })).toStrictEqual([]);
    expect(eventProblems({ ...moving, detail: { minutes: 12 } })).toHaveLength(1);
  });

  it('[EVL-08] an unblock take needs its issue and its count, and an unblock pass needs its counts, its reasons and its list, with the reason of a pass that did not run left out (valid, invalid)', () => {
    const take = { at: AT, v: EVENT_VERSION, event: 'unblock-take' };
    expect(eventProblems({ ...take, detail: { issue: 9, holds: 17 } })).toStrictEqual([]);
    expect(eventProblems({ ...take, detail: { issue: 9 } })).toHaveLength(1);
    const detail = {
      roots: 2,
      taken: 1,
      reasons: { 'no-priority': 1 },
      left: [{ issue: 8, why: 'no-priority' }],
    };
    const pass = { at: AT, v: EVENT_VERSION, event: 'unblock-pass', detail };
    expect(eventProblems(pass)).toStrictEqual([]);
    expect(eventProblems({ ...pass, detail: { ...detail, why: 'no-lease' } })).toStrictEqual([]);
    expect(eventProblems({ ...pass, detail: { ...detail, left: [{ issue: 8 }] } })).toHaveLength(1);
    expect(eventProblems({ ...pass, detail: {} })).toHaveLength(4);
  });

  it('[EVL-09] a list of issues that wait for the owner is optional in a stall event and needed in its own event, and each row needs an issue, hours and a count (valid, invalid)', () => {
    const detail = { ownerCount: 1, owner: [{ issue: 9, hours: 30, holds: 2 }] };
    const line = { at: AT, v: EVENT_VERSION, event: 'owner-waits', detail };
    expect(eventProblems(line)).toStrictEqual([]);
    expect(eventProblems({ ...line, detail: {} })).toHaveLength(2);
    expect(eventProblems({ ...line, detail: { ...detail, owner: [{ issue: 9 }] } })).toHaveLength(
      2,
    );
  });

  it('[EVL-10] the events of the PR lines and of new work take their fields, and a missing or a wrong field is a problem (valid, invalid)', () => {
    const lines = { at: AT, v: EVENT_VERSION, event: 'pr-lines' };
    const detail = {
      openPrs: 4,
      merged: 1,
      lines: 3,
      free: 1,
      freeIssues: [7],
      reasons: { cooldown: 1 },
      gaps: 1,
      gapIssues: [{ issue: 8, state: 'code-review', why: 'no slot lists the stage' }],
      noLine: 0,
      noLinePrs: [],
    };
    expect(eventProblems({ ...lines, detail })).toStrictEqual([]);
    expect(eventProblems({ ...lines, detail: { ...detail, free: 'one' } })).toHaveLength(1);
    const started = { at: AT, v: EVENT_VERSION, event: 'new-work-started' };
    const told = {
      issue: 9,
      state: 'red',
      prLines: 3,
      missed: 0,
      missedIssues: [],
      unblocks: false,
      reasons: {},
    };
    expect(eventProblems({ ...started, detail: told })).toStrictEqual([]);
    expect(eventProblems({ ...started, detail: { ...told, unblocks: 1 } })).toHaveLength(1);
    const more = {
      ...told,
      progress: 'fresh',
      jumped: false,
      startedLeft: 1,
      startedLeftIssues: [7],
      startedWaiting: 2,
      startedReasons: { 'Waiting for owner': 2 },
    };
    expect(eventProblems({ ...started, detail: more })).toStrictEqual([]);
    expect(eventProblems({ ...started, detail: { ...more, startedLeft: 'x' } })).toHaveLength(1);
  });

  it('[EVL-04] an unknown field, a bad name and a bad time are problems, and a value that is no object is told (invalid, exceptional)', () => {
    expect(eventProblems({ at: 'soon', event: 'Bad Name', extra: 1 })).toHaveLength(3);
    expect(eventProblems('text')).toStrictEqual(['#: expected type object']);
  });

  it('[EVL-05] a line with no name, no time or a bad time decodes to nothing, and a field of a wrong type is left out (invalid, exceptional)', () => {
    expect(decodeEvent(undefined)).toBeUndefined();
    expect(decodeEvent({ at: AT })).toBeUndefined();
    expect(decodeEvent({ event: 'x' })).toBeUndefined();
    expect(decodeEvent({ at: 'soon', event: 'x' })).toBeUndefined();
    expect(
      decodeEvent({ at: AT, event: 'x', v: 'two', slot: 1, runId: 2, issue: 'a', detail: [] }),
    ).toStrictEqual({ at: AT, event: 'x' });
  });

  it('[EVL-06] a ready-adopted event names the parts it kept, and one with no saved time is a problem (valid, invalid)', () => {
    const detail = {
      issue: 7,
      state: 'plan',
      savedMs: 9000,
      orderMs: 4000,
      ageMs: 60_000,
      level: 9,
      kept: ['linked'],
      refreshed: [],
    };
    const event = { at: AT, v: EVENT_VERSION, event: 'ready-adopted' };
    expect(eventProblems({ ...event, detail })).toStrictEqual([]);
    expect(eventProblems({ ...event, detail: { ...detail, savedMs: undefined } })).toHaveLength(1);
  });

  it('[EVL-14] the events of the times and of the gauges take their fields, an old op-times line with no places is still right, and a missing count is a problem (valid, invalid)', () => {
    const lineOf = (event: string, detail: Readonly<Record<string, unknown>>) => ({
      at: AT,
      v: EVENT_VERSION,
      event,
      detail,
    });
    const times = { totalMs: 5, steps: { a: 5 }, from: 1, spans: [['a', 0, 5]] };
    const good = [
      lineOf('op-times', { totalMs: 5, steps: { a: 5 } }),
      lineOf('op-times', times),
      lineOf('tick-times', { ...times, tick: 3 }),
      lineOf('claim-times', { ...times, claimed: 0 }),
      lineOf('start-timing', { step: 'slots-open', ms: 4 }),
      lineOf('start-timing', { step: 'first-claim', ms: 4, from: 1, issue: 7 }),
      lineOf('loop-blocked', { ms: 300, from: 1, more: 0 }),
      lineOf('call-times', { from: 1, calls: [['git.fetch', 0, 5]], dropped: 0 }),
      lineOf('op-counts', { ops: 2, names: 1, top: [['a', 2, 0.1]] }),
      lineOf('otel-started', { sample: 1, minSpanMs: 20 }),
      lineOf('otel-spans', { made: 1, sent: 1, failed: 0, dropped: 0, queued: 0 }),
    ];
    for (const line of good) expect(eventProblems(line)).toStrictEqual([]);
    expect(eventProblems(lineOf('tick-times', times))).toHaveLength(1);
    expect(eventProblems(lineOf('otel-spans', { made: 1 }))).toHaveLength(4);
    expect(eventProblems(lineOf('gauges', {}))).toHaveLength(6);
  });
});
