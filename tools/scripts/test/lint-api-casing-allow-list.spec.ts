import { afterEach, describe, expect, it, rs } from '@rstest/core';
import { API_RULES, formatFinding } from '../lint-api.ts';
import { casing, checkCasing } from '../lint-api/casing.ts';
import { readExceptions } from '../lint-api-casing-allow.ts';
import { publicNames } from '../lint-api-casing-names.ts';
import { createFixtureRoot, removeFixtureRoots } from './support/lint-api-root.ts';
import { CHECK_TIMEOUT_MS, ENTRY, apiOf, findingsOf, placesOf } from './support/lint-api-casing.ts';
import { SOURCES } from './support/lint-api-sources.ts';
import { reportOk } from './support/lint-api-entries.ts';
import { valueOf } from './support/api-map-results.ts';

const REPO_ROOT = `${import.meta.dirname}/../../..`;
const LIST = 'tools/scripts/lint-api-casing-allow.json';
const SAMPLE_SOURCE = 'export type AiFailure = string;\n';
const SAMPLE_WARNING =
  'lint:api/casing warning: packages/demo/src/index.ts AiFailure is excepted until 9999-12-31: fixture reason';

interface SampleEntry {
  readonly file: string;
  readonly name: string;
  readonly reason: string;
  readonly expires: string;
}

const sample = (expires: string): SampleEntry => ({
  file: ENTRY,
  name: 'AiFailure',
  reason: 'fixture reason',
  expires,
});

const rootWithList = (list: string): string =>
  createFixtureRoot({
    demo: { files: { 'src/index.ts': SAMPLE_SOURCE, [`../../${LIST}`]: list } },
  });

const rootWithEntries = (...entries: readonly unknown[]): string =>
  rootWithList(JSON.stringify(entries));

const silenceWarnings = () => rs.spyOn(console, 'warn').mockImplementation(() => undefined);

describe('lint:api/casing allow list', () => {
  afterEach(() => {
    rs.restoreAllMocks();
    removeFixtureRoots();
  });

  it(
    '[CA-12] an exception that has not expired warns on every run (valid) [DL-152]',
    () => {
      const root = rootWithEntries(sample('9999-12-31'));
      const warn = silenceWarnings();
      expect(findingsOf(root)).toEqual([]);
      expect(findingsOf(root)).toEqual([]);
      expect(warn.mock.calls).toEqual([[SAMPLE_WARNING], [SAMPLE_WARNING]]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CA-13] an exception ends after its day, and a leap day is a day (invalid)',
    () => {
      const warn = silenceWarnings();
      const api = apiOf(rootWithEntries(sample('2030-05-05')));
      expect(checkCasing(api, '2030-05-05')).toEqual([]);
      expect(warn).toHaveBeenCalledTimes(1);
      const late = checkCasing(api, '2030-05-06');
      expect(late.map((finding) => finding.name)).toEqual(['AiFailure']);
      expect(late[0]?.message).toBe(
        'breaks platform casing: write AIFailure (initialisms in capitals, except at the start of a camelCase name; PC-063); its exception expired on 2030-05-05',
      );
      const past = findingsOf(rootWithEntries(sample('2000-01-01')));
      expect(past.map((finding) => finding.name)).toEqual(['AiFailure']);
      expect(checkCasing(apiOf(rootWithEntries(sample('2028-02-29'))), '2028-02-29')).toEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CA-14] an entry that tolerates nothing is reported (invalid)',
    () => {
      silenceWarnings();
      const entry = sample('9999-12-31');
      const findings = findingsOf(
        rootWithEntries(
          entry,
          { ...entry, name: 'Gone' },
          { ...entry, file: 'packages/demo/src/other.ts' },
        ),
      );
      expect(placesOf(findings)).toEqual([
        [LIST, 1, 'Gone'],
        [LIST, 1, 'AiFailure'],
      ]);
      expect(findings[0]?.message).toBe(
        'no public name in packages/demo/src/index.ts needs this exception: remove it (DL-152)',
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CA-15] a list that cannot be read is a finding that names the list and the entry (exceptional)',
    () => {
      silenceWarnings();
      const entry = sample('9999-12-31');
      const lists: readonly (readonly [string, string])[] = [
        ['{ not json', ''],
        ['{}', ''],
        [JSON.stringify([{ ...entry, reason: ' ' }]), 'entry 0'],
        [JSON.stringify([sample('31/12/2026')]), 'entry 0'],
        [JSON.stringify([sample('2030-02-31')]), 'entry 0'],
        [JSON.stringify([sample('2030-13-01')]), 'entry 0'],
        [JSON.stringify([null]), 'entry 0'],
        [JSON.stringify([entry, sample('2030-01-01')]), 'entry 1'],
      ];
      for (const [list, index] of lists) {
        const root = rootWithList(list);
        const findings = findingsOf(root);
        expect(findings, list).toHaveLength(1);
        expect(findings[0]?.message, list).toContain(LIST);
        expect(findings[0]?.message, list).toMatch(new RegExp(index, 'u'));
      }
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[ACL-55] checkCasing reports an unreadable allow list as one finding on the list, never a throw (invalid)',
    () => {
      silenceWarnings();
      const api = apiOf(rootWithList('{ not json'));
      const findings = checkCasing(api, '2030-01-01');
      expect(findings).toHaveLength(1);
      expect(findings[0]).toMatchObject({ rule: 'casing', file: LIST, line: 1 });
      expect(findings[0]?.message).toBe(
        'casing allow list cannot be read: tools/scripts/lint-api-casing-allow.json cannot be read as JSON',
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CA-16] the repository passes with its exception list, and not on an empty input (valid)',
    () => {
      silenceWarnings();
      expect(reportOk(REPO_ROOT, [casing], SOURCES).findings.map(formatFinding)).toEqual([]);
      const found = publicNames(apiOf(REPO_ROOT));
      // DL-488: group the public names by package. A package with no public name is skipped,
      // and at least one package must yield a name; the sample names prove the walk reads them.
      const byPackage = Map.groupBy(found, ({ packageName }) => packageName);
      const populated = [...byPackage.values()].filter((group) => group.length > 0);
      expect(populated.length).toBeGreaterThanOrEqual(1);
      expect(found.map(({ name }) => name)).toEqual(
        expect.arrayContaining(['run', 'retry', 'wire', 'fakeClock']),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it('[CA-17] the rule is registered with the API check (valid)', () => {
    expect(API_RULES).toContain(casing);
    expect(casing.id).toBe('casing');
  });

  it('[CA-22] the repository allow list holds no DEFAULT_* entry (valid) [DL-356]', () => {
    const defaults = valueOf(readExceptions(REPO_ROOT)).filter(({ name }) =>
      name.startsWith('DEFAULT_'),
    );
    expect(defaults).toStrictEqual([]);
  });
});
