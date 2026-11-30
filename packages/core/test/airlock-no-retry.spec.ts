/*
# core/airlock-no-retry-option (runtime scenarios)

Source: T-1200a (D-H7-01). The compile-time scenarios live in test/typetest-airlock-no-retry.ts.

```gherkin
@core @airlock @D-H7-01
Feature: core/airlock-no-retry-option
  As an author who migrates code that calls a library which throws untyped errors
  I want to write down, on the airlock itself, that it never retries
  so that the "no retry" choice is visible at the call site and no hidden default is implied.

  @SP-12 @DL-56 @DV-14 @QS-34
  Scenario: an airlock written with retry: false makes exactly one call per run
    Given pg = airlock({ classify, retry: false }) and a call spy that resolves 5
    When I run pg(call.fn) once
    Then the outcome is { kind: 'ok', value: 5 }
    And the call spy was called exactly once

  @SP-12 @DL-56 @DV-14
  Scenario: a rejection with retry: false is classified once and is not retried
    Given pg = airlock({ classify, retry: false }) and a call spy that rejects with c
    When I run pg(call.fn)
    Then the outcome is { kind: 'failure', error } where error is the classify result for c
    And the call spy was called exactly once and classify exactly once

  @QS-34 @CC-15
  Scenario: an airlock without the retry field behaves as before
    Given pg = airlock({ classify }) and a call that rejects with c
    When I run pg(call.fn)
    Then the outcome is the same classified failure and the call ran once

  @SP-12 @DL-29
  Scenario: a classify that throws, with retry: false, ends the op as a defect
    Given pg = airlock({ classify, retry: false }) where classify throws k, and a call that rejects
    When I run pg(call.fn)
    Then the outcome is { kind: 'defect', defect: k } and the call ran once

  @SP-12 @DL-29 @DV-06
  Scenario: an abort while the call is pending, with retry: false, rejects with the abort reason
    Given pg = airlock({ classify, retry: false }) and a call that rejects with its signal's reason once aborted
    When I abort the run while the call is pending
    Then the run ends aborted with the signal's reason
    And classify was not called

  @SP-12 @DL-29
  Scenario: a synchronous throw inside the call, with retry: false, is a classified failure
    Given pg = airlock({ classify, retry: false }) and call = () => { throw c }
    When I run pg(call.fn)
    Then the outcome is the classify result for c and the call ran once
```

Unit tests are generated from this BDD description.
Type scenarios (retry: true, {}, 'no' are compile errors; AirlockBaseOptions) are in test/typetest-airlock-no-retry.ts; they fail the package typecheck today.
*/
import { describe, expect, it } from '@rstest/core';
import { airlock } from '../src/airlock.ts';
import { run } from '../src/run.ts';
import { defectOf, reasonOf, spy, untilAborted } from './support/ops.ts';

const classifyThrown = (thrown: unknown): Error => new Error('classified', { cause: thrown });

describe('core/airlock-no-retry-option', () => {
  it('[SP-12 DL-56 DV-14 QS-34] an airlock written with retry: false makes exactly one call per run', async () => {
    const call = spy(() => Promise.resolve(5));
    const pg = airlock({ classify: classifyThrown, retry: false });
    expect(await run(pg(call.fn))).toEqual({ kind: 'ok', value: 5 });
    expect(call.calls.length).toBe(1);
  });

  it('[SP-12 DL-56 DV-14] a rejection with retry: false is classified once and is not retried', async () => {
    const c = new Error('boom');
    const call = spy(() => Promise.reject(c));
    const classify = spy(classifyThrown);
    const outcome = await run(airlock({ classify: classify.fn, retry: false })(call.fn));
    expect(outcome.kind).toBe('failure');
    expect(call.calls.length).toBe(1);
    expect(classify.calls.length).toBe(1);
    expect(classify.calls[0]?.[0]).toBe(c);
  });

  it('[QS-34 CC-15] an airlock without the retry field behaves as before', async () => {
    const call = spy(() => Promise.reject(new Error('boom')));
    const outcome = await run(airlock({ classify: classifyThrown })(call.fn));
    expect(outcome.kind).toBe('failure');
    expect(call.calls.length).toBe(1);
  });

  it('[SP-12 DL-29] a classify that throws, with retry: false, ends the op as a defect', async () => {
    const k = new Error('classify broke');
    const call = spy(() => Promise.reject(new Error('boom')));
    const pg = airlock({
      classify: (): Error => {
        throw k;
      },
      retry: false,
    });
    const outcome = await run(pg(call.fn));
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(k);
    expect(call.calls.length).toBe(1);
  });

  it('[SP-12 DL-29 DV-06] an abort while the call is pending, with retry: false, ends aborted with the reason', async () => {
    const controller = new AbortController();
    const classify = spy(classifyThrown);
    const pg = airlock({ classify: classify.fn, retry: false });
    const pending = run(
      pg((signal) => untilAborted(signal)),
      {},
      { signal: controller.signal },
    );
    const reason = new Error('stop');
    controller.abort(reason);
    const outcome = await pending;
    expect(outcome.kind).toBe('aborted');
    expect(reasonOf(outcome)).toBe(reason);
    expect(classify.calls.length).toBe(0);
  });

  it('[SP-12 DL-29] a synchronous throw inside the call, with retry: false, is a classified failure', async () => {
    const c = new Error('sync');
    const call = spy((): Promise<number> => {
      throw c;
    });
    const outcome = await run(airlock({ classify: classifyThrown, retry: false })(call.fn));
    expect(outcome.kind).toBe('failure');
    expect(call.calls.length).toBe(1);
  });
});
