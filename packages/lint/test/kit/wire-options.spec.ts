/*
Feature: Wire options text
  As a migration rule author
  I want one shared text of the options a migrated wire call carries
  So that migrate-run and migrate-services write the same call

  Scenario: the option text
    Given the shared constant
    Then WIRE_OPTIONS is `{ retryFailedBuild: false }`

  Scenario: a wire call over a map
    Given the map text `flaky`
    Then wireCall gives `wire(flaky, { retryFailedBuild: false })`

  Scenario: a map written inline
    Given the map text `{ store: () => impl }`
    Then wireCall puts it unchanged as the first argument

  Scenario: an empty map text
    Given the empty string
    Then wireCall still gives a call text and never throws

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { WIRE_OPTIONS, wireCall } from '../../src/kit/wire-options.ts';

describe('wire-options', () => {
  it('the option text is retryFailedBuild false', () => {
    expect(WIRE_OPTIONS).toBe('{ retryFailedBuild: false }');
  });

  it('wireCall wraps a map identifier', () => {
    expect(wireCall('flaky')).toBe('wire(flaky, { retryFailedBuild: false })');
  });

  it('wireCall keeps an inline map unchanged', () => {
    expect(wireCall('{ store: () => impl }')).toBe(
      'wire({ store: () => impl }, { retryFailedBuild: false })',
    );
  });

  it('wireCall never throws on an empty map text', () => {
    expect(() => wireCall('')).not.toThrow();
  });
});
