/*
# Feature: importer scan finds runtime factories that a clock-pinning module calls (T-1360)

BDD: ai-plans/bdd/cli/codemod-clock-to-run.feature.md

the scan names the handler factory and the module that calls it with a pinned clock
  Scenario: a factory over a layer parameter, called by a module with a clock layer
    Given handler.ts exports makeHandler(layer) that builds ManagedRuntime.make(layer)
    And fixtures.ts imports it, calls it and mentions Clock.Clock
    Then handler.ts lists makeHandler as a clock runtime export and fixtures.ts lists makeHandler as a clock runtime import

  Scenario: an importer without any clock is not hinted (invalid input)
    Given the same handler.ts and an importer that never mentions a clock
    Then the scan is empty

  Scenario: a factory that builds the runtime from something other than its parameter is not hinted (invalid input)
    Given an exported function with ManagedRuntime.make(Layer.empty)
    Then the scan is empty

  Scenario: an unparsable importer and a non-relative import are ignored (exceptional)
    Given an importer with a syntax error and an importer that imports the factory from a package
    Then the scan is empty

  Scenario: the local alias of an import is listed
    Given fixtures.ts imports makeHandler as build
    Then fixtures.ts lists build

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { scanClockRuntimeFactories } from '../src/compose/importers.ts';

const HANDLER = [
  "import { ManagedRuntime } from 'effect';",
  'export function makeHandler(layer: unknown) {',
  '  const runtime = ManagedRuntime.make(layer);',
  '  return (e: string) => runtime.runPromise(e);',
  '}',
].join('\n');

const sourcesOf = (importer: string, handler = HANDLER): ReadonlyMap<string, string> =>
  new Map([
    ['/p/handler.ts', handler],
    ['/p/fixtures.ts', importer],
  ]);

const WITH_CLOCK = [
  "import { Clock } from 'effect';",
  "import { makeHandler } from './handler.ts';",
  'export const pinned = Clock.Clock;',
  'export const h = makeHandler({});',
].join('\n');

describe('scanClockRuntimeFactories', () => {
  it('[T-1360] lists the factory and the module that calls it beside a clock layer', () => {
    const found = scanClockRuntimeFactories(sourcesOf(WITH_CLOCK));
    expect(found.exports.get('/p/handler.ts')).toEqual(['makeHandler']);
    expect(found.imports.get('/p/fixtures.ts')).toEqual(['makeHandler']);
  });

  it('[T-1360] lists the local alias of the import', () => {
    const found = scanClockRuntimeFactories(
      sourcesOf(
        WITH_CLOCK.replace('{ makeHandler }', '{ makeHandler as build }').replace(
          '= makeHandler(',
          '= build(',
        ),
      ),
    );
    expect(found.imports.get('/p/fixtures.ts')).toEqual(['build']);
  });

  it('[T-1360] an importer without a clock is not hinted (invalid input)', () => {
    const found = scanClockRuntimeFactories(
      sourcesOf(WITH_CLOCK.replace('Clock.Clock', 'undefined')),
    );
    expect(found.exports.size).toBe(0);
    expect(found.imports.size).toBe(0);
  });

  it('[T-1360] a factory over something else than its parameter is not hinted (invalid input)', () => {
    const found = scanClockRuntimeFactories(
      sourcesOf(WITH_CLOCK, HANDLER.replace('make(layer)', 'make(other)')),
    );
    expect(found.exports.size).toBe(0);
    expect(found.imports.size).toBe(0);
  });

  it('[T-1360] an unparsable importer and a package import are ignored (exceptional)', () => {
    expect(scanClockRuntimeFactories(sourcesOf('const = ;')).exports.size).toBe(0);
    const packaged = WITH_CLOCK.replace("'./handler.ts'", "'some-package'");
    expect(scanClockRuntimeFactories(sourcesOf(packaged)).imports.size).toBe(0);
  });
});
