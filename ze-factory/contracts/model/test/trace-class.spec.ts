import { describe, expect, it } from '@rstest/core';
import { TRACE_CLASSES, traceClassOf } from '../src/index.ts';

const BY_CAUSE: readonly (readonly [string, string])[] = [
  ['outage', 'outage'],
  ['rate-limited', 'rate-limited'],
  ['ambiguous-write', 'ambiguous-write'],
  ['stale', 'stale'],
  ['credentials-lost', 'credentials-lost'],
  ['permission-denied', 'permission-denied'],
  ['invalid-transition', 'invalid-transition'],
  ['unrecognized', 'unrecognized'],
  ['ownership-lost', 'ownership-lost'],
  ['stopped-by-a-person', 'stopped-by-person'],
  ['stopped', 'stopped-by-person'],
  ['retired', 'stopped-by-person'],
  ['start-exited', 'harness-exited'],
  ['died', 'harness-exited'],
  ['session-lost', 'harness-exited'],
  ['agent-error', 'harness-exited'],
  ['session-not-ready', 'harness-exited'],
  ['prompt-not-accepted', 'harness-exited'],
  ['prompt-not-delivered', 'harness-exited'],
  ['unsafe-line', 'harness-exited'],
  ['hung-model', 'environment'],
  ['hung-tool', 'session-stuck'],
  ['silent-run', 'environment'],
  ['active-run', 'session-stuck'],
  ['unknown-state', 'environment'],
  ['stuck', 'session-stuck'],
  ['pass-too-long', 'session-stuck'],
  ['start-needs-person', 'needs-person'],
  ['blocked-dialog', 'needs-person'],
  ['blocked-dialog-running', 'needs-person'],
  ['paused-too-often', 'needs-person'],
  ['result-invalid', 'model-result-invalid'],
  ['result-missing', 'model-result-invalid'],
  ['no-result', 'model-result-invalid'],
  ['bad-result', 'model-result-invalid'],
  ['too-many-input-rounds', 'model-result-invalid'],
  ['effect-refused', 'model-result-invalid'],
  ['effect-refused-after-release', 'model-result-invalid'],
  ['session-pushed', 'model-result-invalid'],
  ['release-not-clean', 'model-result-invalid'],
  ['lease-lost', 'ownership-lost'],
  ['lease-unknown', 'lease-expired'],
  ['release-unknown', 'ambiguous-write'],
  ['not-eligible', 'stale'],
  ['item-changed', 'stale'],
  ['resume', 'lease-expired'],
  ['already-closed', 'stale'],
  ['worktree-add-failed', 'runner-fault'],
  ['state-failed', 'runner-fault'],
  ['code-fault', 'runner-fault'],
  ['read-failed', 'outage'],
  ['no-worktree-name', 'runner-fault'],
  ['order-invalid', 'runner-fault'],
  ['work-order-missing', 'runner-fault'],
  ['route-invalid', 'runner-fault'],
  ['run-folder-unwritable', 'runner-fault'],
  ['run-folder-unreadable', 'runner-fault'],
  ['snapshot-unreadable', 'runner-fault'],
  ['self-check-failed', 'runner-fault'],
  ['stand-on-main', 'runner-fault'],
];

const BY_PREFIX: readonly (readonly [string, string])[] = [
  ['gate-failed: clean-room', 'gate-refused'],
  ['gate-failed: red-scope', 'gate-refused'],
  ['gate-failed: preflight', 'gate-refused'],
  ['gate-failed: stopped-by-a-person', 'stopped-by-person'],
  ['gate-failed: foreign-commits: a b', 'stale'],
  ['gate-failed: git status', 'runner-fault'],
  ['gate-failed: gate-token: x', 'runner-fault'],
  ['gate-failed: gate-output: x', 'runner-fault'],
  ['ownership-unknown: outage', 'lease-expired'],
  ['pull-head-in-fork: octo-fork/repo', 'needs-person'],
  ['prepare-failed: a', 'runner-fault'],
  ['base-unavailable: a', 'runner-fault'],
  ['defect: boom', 'runner-fault'],
  ['runEffects boom', 'runner-fault'],
];

describe('trace class: unit tests generated from this BDD description: Given the outcome and the cause of a run, When its class is read, Then each cause word of the runner maps to one class of the closed list, only a completed or handed-off run has none, and a free cause of the runner names a failure class or falls to unrecognized, and a cause that the model wrote on a failed or blocked run is model-reported', () => {
  it('[ADTC-01] every cause word of the runner maps to its class (valid)', () => {
    for (const [cause, expected] of BY_CAUSE) {
      expect(traceClassOf('failed', cause), cause).toBe(expected);
    }
  });

  it('[ADTC-02] every cause prefix maps to its class (valid)', () => {
    for (const [cause, expected] of BY_PREFIX) {
      expect(traceClassOf('failed', cause), cause).toBe(expected);
    }
  });

  it('[ADTC-03] a completed or handed-off run has no class, a stopped run is stopped by a person and an ownership loss is its own class (valid)', () => {
    expect(traceClassOf('completed', undefined)).toBe('none');
    expect(traceClassOf('completed', 'stuck')).toBe('none');
    expect(traceClassOf('handed-off', 'outage')).toBe('none');
    expect(traceClassOf('stopped', undefined)).toBe('stopped-by-person');
    expect(traceClassOf('stopped', 'anything')).toBe('stopped-by-person');
    expect(traceClassOf('ownership-lost', undefined)).toBe('ownership-lost');
  });

  it('[ADTC-04] a free cause on a failed run is unrecognized unless it names a failure class, and a blocked or paused run needs a person (invalid)', () => {
    expect(traceClassOf('failed', 'the plan names no file')).toBe('unrecognized');
    expect(traceClassOf('failed', undefined)).toBe('unrecognized');
    expect(traceClassOf('failed', 'the tracker had an outage again')).toBe('outage');
    expect(traceClassOf('failed', 'got rate-limited, then stale')).toBe('rate-limited');
    expect(traceClassOf('failed', 'outages are rare')).toBe('unrecognized');
    expect(traceClassOf('blocked', 'the plan names no file')).toBe('needs-person');
    expect(traceClassOf('blocked', undefined)).toBe('needs-person');
    expect(traceClassOf('paused', 'a question')).toBe('needs-person');
    expect(traceClassOf('paused', undefined)).toBe('needs-person');
  });

  it('[ADTC-05] every result is in the closed list, and an empty cause string falls to the free rules (exceptional)', () => {
    for (const [cause] of [...BY_CAUSE, ...BY_PREFIX, ['', ''], ['x', 'x']]) {
      for (const outcome of ['failed', 'blocked', 'paused', 'ownership-lost', 'stopped'] as const) {
        expect(TRACE_CLASSES).toContain(traceClassOf(outcome, cause));
      }
    }
    expect(traceClassOf('failed', '')).toBe('unrecognized');
    expect(traceClassOf('blocked', '')).toBe('needs-person');
    expect(new Set(TRACE_CLASSES).size).toBe(TRACE_CLASSES.length);
  });

  it('[ADTC-06] a run that the cap bound cut has the class cap-stop, as a stopped run and as a failed one, and a stop by a person keeps its class (valid, invalid)', () => {
    expect(TRACE_CLASSES).toContain('cap-stop');
    expect(traceClassOf('stopped', 'cap-drain-timeout')).toBe('cap-stop');
    expect(traceClassOf('failed', 'cap-drain-timeout')).toBe('cap-stop');
    expect(traceClassOf('stopped', 'stopped-by-a-person')).toBe('stopped-by-person');
    expect(traceClassOf('stopped', undefined)).toBe('stopped-by-person');
    expect(traceClassOf('failed', 'gate-failed: cap-drain-timeout')).toBe('gate-refused');
  });

  it('[ADTC-09] a failed or blocked run with a cause that the model wrote is model-reported, and a failure class that the text names still wins on a failed or blocked run (valid)', () => {
    const text = 'The required pre-commit hook exited 1 and gave no further failure detail.';
    expect(traceClassOf('failed', text, 'model')).toBe('model-reported');
    expect(traceClassOf('blocked', text, 'model')).toBe('model-reported');
    expect(traceClassOf('failed', 'the tracker had an outage again', 'model')).toBe('outage');
    expect(traceClassOf('blocked', 'got rate-limited by the tracker', 'model')).toBe(
      'rate-limited',
    );
    expect(traceClassOf('failed', 'stuck', 'model')).toBe('model-reported');
    expect(traceClassOf('failed', 'gate-failed: preflight', 'model')).toBe('model-reported');
  });

  it('[ADTC-10] a cause of the runner keeps the class of the runner and an unknown runner cause stays unrecognized, as the source is runner when none is given (invalid)', () => {
    expect(traceClassOf('failed', 'something new', 'runner')).toBe('unrecognized');
    expect(traceClassOf('failed', 'something new')).toBe('unrecognized');
    expect(traceClassOf('failed', 'gate-failed: preflight', 'runner')).toBe('gate-refused');
    expect(traceClassOf('blocked', 'something new', 'runner')).toBe('needs-person');
  });

  it('[ADTC-11] a model cause that is empty or blank, and an outcome that is not failed or blocked, never give model-reported (exceptional)', () => {
    expect(traceClassOf('failed', undefined, 'model')).toBe('unrecognized');
    expect(traceClassOf('failed', '', 'model')).toBe('unrecognized');
    expect(traceClassOf('failed', '   ', 'model')).toBe('unrecognized');
    expect(traceClassOf('blocked', undefined, 'model')).toBe('needs-person');
    expect(traceClassOf('completed', 'text', 'model')).toBe('none');
    expect(traceClassOf('handed-off', 'text', 'model')).toBe('none');
    expect(traceClassOf('stopped', 'text', 'model')).toBe('stopped-by-person');
    expect(traceClassOf('ownership-lost', 'text', 'model')).toBe('ownership-lost');
    expect(traceClassOf('paused', 'text', 'model')).toBe('needs-person');
    expect(TRACE_CLASSES).toContain('model-reported');
  });

  it('[ADTC-20] provider-wait gives the trace class outage (valid)', () => {
    expect(traceClassOf('failed', 'provider-wait')).toBe('outage');
  });

  it('[ADTC-21] gate-tool-fault: preflight: crashed gives runner-fault and continue-refused: no run gives runner-fault (valid)', () => {
    expect(traceClassOf('failed', 'gate-tool-fault: preflight: crashed')).toBe('runner-fault');
    expect(traceClassOf('failed', 'continue-refused: no run')).toBe('runner-fault');
  });

  it('[TCX-01] paused with the model cause stopped gives needs-person, not stopped-by-person (invalid)', () => {
    expect(traceClassOf('paused', 'stopped', 'model')).toBe('needs-person');
    expect(traceClassOf('paused', 'waiting for a key', 'model')).toBe('needs-person');
    expect(traceClassOf('paused', undefined, 'model')).toBe('needs-person');
  });

  it('[TCX-02] stopped with the cause pr-cap gives cap-stop, and another stopped cause stays stopped-by-person (valid)', () => {
    expect(traceClassOf('stopped', 'pr-cap')).toBe('cap-stop');
    expect(traceClassOf('stopped', 'stopped-by-a-person')).toBe('stopped-by-person');
  });

  it('[TCX-03] release-not-clean-after-push gives model-result-invalid (valid)', () => {
    expect(traceClassOf('failed', 'release-not-clean-after-push')).toBe('model-result-invalid');
  });

  it('[TCX-04] a blocked or failed run with the cause environment: has the class environment, from the runner and from the model (valid)', () => {
    expect(traceClassOf('blocked', 'environment: EPERM on ::1:3000', 'model')).toBe('environment');
    expect(traceClassOf('blocked', 'environment: EPERM on ::1:3000')).toBe('environment');
    expect(traceClassOf('failed', 'environment: the pnpm signature check failed')).toBe(
      'environment',
    );
    expect(TRACE_CLASSES).toContain('environment');
  });

  it('[TCX-05] a runner cause that only mentions the environment later is no environment class, and a blocked run with no cause stays needs-person (invalid, exceptional)', () => {
    expect(traceClassOf('blocked', 'it waits for the environment of a person')).toBe(
      'needs-person',
    );
    expect(traceClassOf('blocked', undefined)).toBe('needs-person');
  });

  it('[TCX-06] a failed run with the cause gate-remote-unreachable has the class environment, and a cause that only mentions it later does not (valid, invalid)', () => {
    expect(traceClassOf('failed', 'gate-remote-unreachable: main-merge: git fetch: refused')).toBe(
      'environment',
    );
    expect(traceClassOf('failed', 'it was gate-remote-unreachable: x')).not.toBe('environment');
  });
});
