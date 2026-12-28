import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { MAPPING, MODULE_FATES } from '../../../../lint/src/mapping.ts';
import { BUNDLES, BUNDLES_DIR } from '../../../../lint/test/support/mapping-fixtures.ts';

interface CitedLine {
  readonly bundle: string;
  readonly from: number;
  readonly to: number;
}

function parseSource(source: string): readonly CitedLine[] {
  const cited: CitedLine[] = [];
  let bundle = '';
  for (const part of source.split(/[,;]/)) {
    const match = /^\s*(?:(C\d+):)?(\d+)(?:-(\d+))?\s*$/.exec(part);
    if (match === null) {
      continue;
    }
    bundle = match[1] ?? bundle;
    const from = Number(match[2]);
    cited.push({
      bundle,
      from,
      to: match[3] === undefined ? from : Number(match[3]),
    });
  }
  return cited;
}

const bundleLines = new Map<string, readonly string[]>();

function linesOf(bundle: string): readonly string[] {
  const cached = bundleLines.get(bundle);
  if (cached !== undefined) {
    return cached;
  }
  const file = BUNDLES.find((name) => name.startsWith(`${bundle}-`));
  const lines =
    file === undefined ? [] : readFileSync(resolve(BUNDLES_DIR, file), 'utf8').split('\n');
  bundleLines.set(bundle, lines);
  return lines;
}

function lineAt(bundle: string, line: number): string {
  return linesOf(bundle)[line - 1] ?? '';
}

function headingBefore(bundle: string, line: number): string {
  const lines = linesOf(bundle);
  for (let index = Math.min(line, lines.length) - 1; index >= 0; index -= 1) {
    const match = /^# packages\/effect\/(\S+) →/.exec(lines[index] ?? '');
    if (match?.[1] !== undefined) {
      return match[1];
    }
  }
  return '';
}

const ORIGIN_TOKEN = /^(?:pr55|core\.md §\S+|[CG]\d+|migration-automatic(?:-supplement)?)$/;

function onlyOriginTokens(source: string): boolean {
  const parts = source.split(/[,;]/).map((part) => part.trim());
  return parts.length > 0 && parts.every((part) => ORIGIN_TOKEN.test(part));
}

function citesName(item: CitedLine | undefined, name: string): boolean {
  let found = false;
  if (item !== undefined) {
    for (let line = item.from; line <= item.to; line += 1) {
      found ||= lineAt(item.bundle, line).includes(name);
    }
  }
  return found;
}

function mappingOffenders(): readonly string[] {
  const offenders: string[] = [];
  for (const entry of MAPPING) {
    const name = entry.member === '' ? entry.module : entry.member;
    const cited = parseSource(entry.source);
    if (cited.length === 0 && onlyOriginTokens(entry.source)) {
      continue;
    }
    const items = cited.length === 0 ? [undefined] : cited;
    for (const item of items) {
      if (!citesName(item, name)) {
        offenders.push(`${entry.key} (${name}) ${entry.source}`);
      }
    }
  }
  return offenders;
}

function fateOffenders(): readonly string[] {
  const offenders: string[] = [];
  for (const fate of MODULE_FATES) {
    const cited = parseSource(fate.source);
    const items = cited.length === 0 ? [undefined] : cited;
    for (const item of items) {
      const ok =
        item !== undefined &&
        lineAt(item.bundle, item.from).startsWith('Module disposition:') &&
        headingBefore(item.bundle, item.from) === fate.module;
      if (!ok) {
        offenders.push(`${fate.module} ${fate.source}`);
      }
    }
  }
  return offenders;
}

describe('mapping provenance', () => {
  it('[MPV-01] points every MAPPING source at a line that mentions the member', () => {
    const offenders = mappingOffenders();
    expect(offenders.slice(0, 20), `${String(offenders.length)} offenders`).toStrictEqual([]);
  });

  it('[MPV-02] points every module fate at its Module disposition line', () => {
    const offenders = fateOffenders();
    expect(offenders.slice(0, 20), `${String(offenders.length)} offenders`).toStrictEqual([]);
  });
});
