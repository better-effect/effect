/*
Feature: core/op-name
  As an application author
  I want to give an op its name where I define it, op<Spec>('loadUser')(body)
  So that the name is the function's own name and shows up in stack frames, spans and lists of live ops

  Governing rules: DL-50 (name at definition), DV-37, SP-15. Transitional (D-H7-02): the name argument is optional
  until T-1105 makes it required; without a name the op falls back to the body function's name, then to "anonymous".
  Naming never changes how an op runs. Reading the name is plain `Function.name`.
  Fixtures: class NotFound extends Tagged('NotFound') {}; type Spec = { errors: NotFound }.

  @DL-50 @DV-37 @SP-15
  Scenario: a named op carries its name
    Given the builder op('loadUser')
    When I pass it an async body
    Then the returned op has name "loadUser"

  @DL-50 @SP-15
  Scenario: the given name wins over the body function's own name
    Given op('loadUser') and a body declared as async function fetchRow
    Then the returned op has name "loadUser"

  @DL-50 @SP-15
  Scenario: one named builder names every op it builds
    Given const build = op('loadUser')
    When I build two ops from two different bodies
    Then both have name "loadUser" and they are two different values

  @DL-50 @DV-37
  Scenario: without a name the body function's name is used (transitional)
    Given op() and a body declared as async function fetchRow
    Then the returned op has name "fetchRow"

  @DL-50 @DV-37
  Scenario: without a name and with an anonymous body the name is "anonymous"
    Given op() and an arrow function passed inline as the body
    Then the returned op has name "anonymous"

  @DL-50 @SP-15
  Scenario: the name is also accepted together with a spec type
    Given op<Spec>('loadUser')
    Then the returned op has name "loadUser" and its type is the same as the one op<Spec>() builds

  @DL-50 @SP-15
  Scenario: naming does not change behaviour
    Given op<Spec>('loadUser') with a body that returns 1, and another that fails with NotFound
    When I run each
    Then the first resolves ok with 1 and the second resolves a failure carrying the NotFound

  @DL-50 @invalid
  Scenario: an empty name is rejected where the op is defined
    When I call op('')
    Then it throws a RangeError at that call
    And no body has been run

  @DL-50 @SP-15 @exceptional
  Scenario: the name shows in a defect stack frame
    Given op('loadUser') and a body that awaits once and then throws an Error
    When I run the op
    Then the outcome is a defect whose stack mentions "loadUser"

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { op } from '../src/op.ts';
import { run } from '../src/run.ts';
import { Tagged } from '../src/tagged.ts';
import { expectEqual } from './support/expect-type.ts';

class NotFound extends Tagged('NotFound') {}
interface Spec {
  errors: NotFound;
}

describe('core/op-name', () => {
  it('[DL-50 DV-37 SP-15] a named op carries its name', () => {
    const named = op('loadUser')(async () => Promise.resolve(1));
    expect(named.name).toBe('loadUser');
  });

  it("[DL-50 SP-15] the given name wins over the body function's own name", () => {
    async function fetchRow(): Promise<number> {
      return Promise.resolve(1);
    }
    expect(op('loadUser')(fetchRow).name).toBe('loadUser');
  });

  it('[DL-50 SP-15] one named builder names every op it builds', () => {
    const build = op('loadUser');
    const first = build(async () => Promise.resolve(1));
    const second = build(async () => Promise.resolve('two'));
    expect(first.name).toBe('loadUser');
    expect(second.name).toBe('loadUser');
    expect(first).not.toBe(second);
  });

  it("[DL-50 DV-37] without a name the body function's name is used (transitional)", () => {
    async function fetchRow(): Promise<number> {
      return Promise.resolve(1);
    }
    expect(op()(fetchRow).name).toBe('fetchRow');
  });

  it('[DL-50 DV-37] without a name and with an anonymous body the name is "anonymous"', () => {
    expect(op()(async () => Promise.resolve(1)).name).toBe('anonymous');
  });

  it('[DL-50 SP-15] the name is also accepted together with a spec type', () => {
    const named = op<Spec>('loadUser')(async () => Promise.resolve(1));
    const unnamed = op<Spec>()(async () => Promise.resolve(1));
    expect(named.name).toBe('loadUser');
    expect(unnamed.name).toBe('anonymous');
    expectEqual<typeof named, typeof unnamed>();
  });

  it('[DL-50 SP-15] naming does not change behaviour', async () => {
    const good = op<Spec>('loadUser')(async () => Promise.resolve(1));
    const notFound = new NotFound();
    const bad = op<Spec>('loadUser')(async (ctx) => {
      await Promise.resolve();
      return ctx.fail(notFound);
    });
    expect(await run(good)).toEqual({ kind: 'ok', value: 1 });
    expect(await run(bad)).toEqual({ kind: 'failure', error: notFound });
  });

  it('[DL-50 invalid] an empty name is rejected where the op is defined', () => {
    let ran = false;
    expect(() => {
      const build = op('');
      build(async () => {
        ran = true;
        return Promise.resolve(1);
      });
    }).toThrow(RangeError);
    expect(ran).toBe(false);
  });

  it('[DL-50 SP-15 exceptional] the name shows in a defect stack frame', async () => {
    const failing = op('loadUser')(async () => {
      await Promise.resolve();
      throw new Error('boom');
    });
    const outcome = await run(failing);
    expect(outcome.kind).toBe('defect');
    const stack =
      outcome.kind === 'defect' && outcome.defect instanceof Error
        ? outcome.defect.stack
        : undefined;
    expect(stack).toContain('loadUser');
  });
});
