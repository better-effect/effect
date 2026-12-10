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
    expect(found.exports.get('/p/handler.ts')).toStrictEqual(['makeHandler']);
    expect(found.imports.get('/p/fixtures.ts')).toStrictEqual(['makeHandler']);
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
    expect(found.imports.get('/p/fixtures.ts')).toStrictEqual(['build']);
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
