import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { SUBPATH_FATES, subpathFateOf } from '../../../../lint/src/mapping/subpath-fates.ts';
import { BUNDLES_DIR } from '../../../../lint/test/support/mapping-fixtures.ts';

const TARGET_LIMIT = 160;
const AREA_BUNDLES = ['C17', 'C18', 'C23', 'C30', 'C32', 'C33', 'C34', 'C35'];
const HEADING = /^# packages\/(\S+) →/;
const AREA_PATH =
  /^(?:effect\/(?:crypto|encoding|jose|net|protobuf|socket)|platform\/(?:node|node-shared|bun|deno|browser|cloudflare))\//;
const DISPOSITION = /^Module disposition: ([a-z-]+)/;
const ENCODING = 'effect/encoding';

function linesOf(bundle: string): readonly string[] {
  const file = readdirSync(BUNDLES_DIR).find((name) => name.startsWith(`${bundle}-`));
  return file === undefined ? [] : readFileSync(resolve(BUNDLES_DIR, file), 'utf8').split('\n');
}

function moduleOfPath(path: string): string {
  return path.replace(/^platform\//, '@effect/platform-').replace(/\/index$/, '');
}

function headingBefore(lines: readonly string[], line: number): string {
  const heading = lines.slice(0, line).findLast((text) => HEADING.test(text)) ?? '';
  return moduleOfPath(HEADING.exec(heading)?.[1] ?? '');
}

function areaModules(): readonly string[] {
  return AREA_BUNDLES.flatMap((bundle) =>
    linesOf(bundle).flatMap((line) => {
      const path = HEADING.exec(line)?.[1] ?? '';
      return AREA_PATH.test(path) ? [moduleOfPath(path)] : [];
    }),
  );
}

function sourceOffenders(): readonly string[] {
  return SUBPATH_FATES.filter((fate) => {
    const [bundle = '', number = ''] = fate.source.split(':');
    const lines = linesOf(bundle);
    const line = Number(number);
    const cited = DISPOSITION.exec(lines[line - 1] ?? '')?.[1];
    return cited !== fate.disposition || headingBefore(lines, line) !== fate.module;
  }).map((fate) => `${fate.module} ${fate.source}`);
}

function hasFate(module: string): boolean {
  return module.startsWith(`${ENCODING}/`)
    ? SUBPATH_FATES.some((fate) => fate.module === module)
    : subpathFateOf(module) !== undefined;
}

describe('subpath fate provenance', () => {
  it('[SFP-01] each row cites the disposition line of its module', () => {
    expect(SUBPATH_FATES.length).toBeGreaterThan(0);
    expect(sourceOffenders()).toStrictEqual([]);
  });

  it('[SFP-02] each module of the areas in the conversion bundles has a fate', () => {
    const modules = areaModules();
    expect(modules.length).toBeGreaterThan(0);
    expect(modules.filter((module) => !hasFate(module))).toStrictEqual([]);
  });

  it('[SFP-03] the table is frozen, unique, short and safe for a prototype name', () => {
    const names = SUBPATH_FATES.map((fate) => fate.module);
    expect(Object.isFrozen(SUBPATH_FATES)).toBe(true);
    expect(SUBPATH_FATES.filter((fate) => !Object.isFrozen(fate))).toStrictEqual([]);
    expect(names).toHaveLength(new Set(names).size);
    expect(SUBPATH_FATES.filter((fate) => fate.target.length > TARGET_LIMIT)).toStrictEqual([]);
    expect(subpathFateOf('__proto__')).toBeUndefined();
  });
});
