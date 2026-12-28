import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { homeOf, instanceIDOf } from '@better-effect/zf-model';
import { instanceHomeOf } from '../src/wiring-leftovers.ts';

describe('instance home: unit tests generated from this BDD description: Given the home of the runner as the environment names it, When the runner makes its instance id, Then an absolute home keeps the id that its path gives, a relative home is made absolute against the working folder first so that two runners in two folders never share an id, and an empty home still gives a well formed id (ADLI-01)', () => {
  it('[ADLI-01] an absolute home path is used as it is, so that the instance id of an absolute home does not change (valid)', () => {
    expect(instanceHomeOf('/home/octo/.agent-director')).toBe('/home/octo/.agent-director');
    expect(instanceHomeOf('/home/octo/.agent-director/')).toBe('/home/octo/.agent-director/');
    expect(instanceIDOf(instanceHomeOf('/data/director'))).toBe(instanceIDOf('/data/director'));
    expect(instanceIDOf(instanceHomeOf(homeOf({}, '/home/octo')))).toBe(
      instanceIDOf('/home/octo/.better-effect/agent-director'),
    );
  });

  it('[ADLI-02] a relative home path is resolved against the working folder, so that the same relative text in two folders gives two ids (invalid)', () => {
    const resolved = path.resolve('state/home');
    expect(instanceHomeOf('state/home')).toBe(resolved);
    expect(instanceHomeOf('./state/home')).toBe(resolved);
    expect(instanceIDOf(instanceHomeOf('state/home'))).not.toBe(instanceIDOf('state/home'));
    expect(instanceIDOf(instanceHomeOf('state/home'))).not.toBe(instanceIDOf('other/home'));
  });

  it('[ADLI-03] an empty home path gives a well formed instance id (exceptional)', () => {
    expect(instanceIDOf(instanceHomeOf(''))).toMatch(/^[0-9a-f]{16}$/u);
  });
});
