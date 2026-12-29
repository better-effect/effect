import { expect } from '@rstest/core';
import type { ApiFinding, PublicApi } from '../../lint-api-types.ts';
import { casing } from '../../lint-api/casing.ts';
import { publicNames } from '../../lint-api-casing-names.ts';
import { createFixtureRoot } from '@better-effect/tools-test-support/lint-api-root';
import { SOURCES } from './lint-api-sources.ts';
import { apiOk, reportOk } from './lint-api-entries.ts';

export const CHECK_TIMEOUT_MS = 60_000;
export const ENTRY = 'packages/demo/src/index.ts';

export const lines = (...rows: readonly string[]): string => `${rows.join('\n')}\n`;

export const rootOf = (...rows: readonly string[]): string =>
  createFixtureRoot({ demo: lines(...rows) });

export const apiOf = (root: string): PublicApi => apiOk(root, SOURCES);

export const findingsOf = (root: string): readonly ApiFinding[] =>
  reportOk(root, [casing], SOURCES).findings;

export const namesOf = (root: string): readonly string[] =>
  publicNames(apiOf(root))
    .map((found) => found.name)
    .toSorted();

export const fixOf = (finding: ApiFinding): string =>
  /write (\S+)/.exec(finding.message)?.[1] ?? '';

export const byRow = (rows: readonly string[]): readonly string[] => rows.toSorted();

export function fixesOf(findings: readonly ApiFinding[]): readonly string[] {
  expect(findings.filter((finding) => finding.rule !== 'casing')).toStrictEqual([]);
  return byRow(findings.map((finding) => `${finding.name} -> ${fixOf(finding)}`));
}

export const placesOf = (
  findings: readonly ApiFinding[],
): readonly (readonly [string, number, string])[] =>
  findings.map((finding) => [finding.file, finding.line, finding.name]);
