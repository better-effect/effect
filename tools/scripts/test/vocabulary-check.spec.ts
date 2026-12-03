/*
@tools @DL-170 @Q90 @Q109
Feature: vocabulary check, one name per meaning
  Each meaning has one public name (DL-170). The file "tools/scripts/vocabulary.json" lists each meaning with
  its chosen name, the banned synonyms, the places where the ban holds and the decisions that settled it. The
  check "tools/scripts/vocabulary-check.ts" reports a declared name that an entry bans in that place. Uses of a
  name are never findings. This is repository tooling with no upstream behaviour (ST-46), so no scenario has a
  @B- or @upstream tag.

  "A fixture" is a temporary git repository with the repository's tsconfig.base.json, whose packages have the
  export shape of a real package. "The duration entry" bans "timeoutMs", "detachGraceMs", "retryAfterMs",
  "idleMs" and the pattern [a-z](Ms|Millis|Milliseconds|Seconds|Secs)$ for members and parameters (DL-168).
  "The run options entry" bans "RunContext" in the default places and chooses "RunOptions" (Q59).

  Scenario: [V-01] a valid vocabulary file is read in order (valid)
    Given a version 1 file with two entries
    When it is read
    Then the entries keep their order, "decision" is split into ids and "bannedPattern" is a regular expression with the u flag
    And an entry without "where" holds for exports, classes, members and parameters
    And "g4Table" is read as "pending" or "active"

  Scenario Outline: [V-02] a malformed vocabulary file is rejected (invalid)
    Given a file with <defect>
    When it is read
    Then a VocabularyError names the defect and, for an entry defect, the entry index

    Examples:
      | defect                            |
      | invalid JSON                      |
      | "version" 2                       |
      | an entry without "meaning"        |
      | an entry without "name"           |
      | an entry without "banned"         |
      | an entry without "decision"       |
      | "banned" that is not a string list |
      | the pattern "(("                  |
      | the decision id "DL5"             |
      | no "g4Table"                      |
      | "g4Table" "on"                    |

  Scenario: [V-03] two entries with one meaning are rejected (invalid)
    Given two entries whose meanings differ only in case and outer spaces
    Then reading fails with duplicate meaning "<meaning>" at entries 0 and 1

  Scenario: [V-04] the decision ids and the entries must match (invalid)
    Given an entry that cites an id which is not in "decisions"
    Then reading fails with "unknown decision id <id> in entry <i>"
    Given a "decisions" id that no entry cites
    Then reading fails with "unused decision id <id>"

  Scenario Outline: [V-05] a banned name that no place can match is rejected (invalid)
    Given an entry with <defect>
    Then reading fails with a VocabularyError

    Examples:
      | defect                                                          |
      | the quoted name 'TimeoutError' banned for members only          |
      | the name "@better-effect/core/types" banned with no subpath place |
      | a place of the unknown kind "flag"                              |

  Scenario: [V-06] the committed vocabulary holds the seed of decided names (valid)
    Given the committed "tools/scripts/vocabulary.json"
    Then it parses, and every entry cites at least one id that is a key of "decisions"
    And for each seed row below, one entry has that name and cites at least those ids:
      airlock DL-05 DL-72; TimeoutLimitError DL-144 Q51; asResult DL-153; retryOnError DL-156; retryIf DL-156;
      @better-effect/core DL-166; a unit-free name (timeout, detachGrace, retryAfter, idle) DL-168;
      KeyValueStore DL-171 Q69; fromCallback DL-174; experimental DL-179; withSpan Q53 Q99; unwrap Q52;
      memo Q54; Topic Q55; Channel Q56; Gate Q57; Ok, Err, ok(), err(), 'failure' Q58; RunOptions Q59; map Q60;
      jitter Q62; assertOk Q64; assertFailure Q64; setTime Q65; whenEmpty Q66; delete Q67;
      generateText, generateObject, streamText Q70; McpUnsupportedError Q71; McpLimitError Q71;
      McpValidationError Q71; toTool Q72; toMcpTool Q72; IoErrorKind Q73b; DatagramSocketFailure Q73c;
      GeolocationFailure Q73d; toGeolocationFailure Q73d; DnsError Q73e; toDnsError Q73e;
      AsymmetricAlgorithm Q74; JwsAlgorithm Q74; RegisteredClaims Q74; WorkloadIdentityOptions Q74

  Scenario: [V-08] banned declared names of the public surface are found (valid)
    Given a source that declares the class "RunContext", the option "timeoutMs" and the parameter "retryAfterMs"
    When the surface is checked with the run options entry and the duration entry
    Then exactly those three are found, sorted by file and line, each with its chosen name and decision ids
    And the first reads "packages/demo/src/index.ts:1: vocabulary RunContext: use RunOptions (Q59)"

  Scenario: [V-09] a banned name counts only for the owners of its entry (valid)
    Given "set" banned for members of "FakeClock", declared by "FakeClock" and by "Store"
    Then only the member of "FakeClock" is found
    Given "remove" banned for members of "TaskMap*" except "TaskMapOptions"
    Then it is found in "TaskMap" and not in "TaskMapOptions"

  Scenario: [V-10] an error class and its name tag are found separately (valid)
    Given "TimeoutError" banned for classes and for literals of "*Error"
    Then a class "TimeoutError" built with NamedError('TimeoutError') is found as a class and as a literal
    And a literal of the type alias "AbortName" is not found

  Scenario: [V-11] the pattern needs a lower-case letter before the unit, and allowed names stay legal (valid)
    Given the members "timeoutMs", "ms" and "Seconds" and the parameter "intervalSecs"
    Then the duration entry finds "timeoutMs" and "intervalSecs"
    And with "timeoutMs" allowed it finds only "intervalSecs"

  Scenario: [V-12] every reachable declaration of every source entry is checked, for every package that reaches it (valid)
    Given an exported function whose option type is a non-exported interface of its package
    Then a banned member of that interface is found
    And two interfaces that refer to each other end the walk
    And a banned member behind four non-exported interfaces is found at its line
    And a banned class in the source of a second export "./extra" is found
    Given a package "alpha" that declares an interface and a package "zeta" whose function takes it
    Then its banned member is found once for the package place "alpha", "zeta" or none, and not for "other"
    And the same holds when "zeta" declares it and "alpha" takes it

  Scenario: [V-13] code blocks of documents are checked for declarations and imports (valid)
    Given a markdown text with a "ts" block that declares "class RunContext" and uses Error, Effect.Queue and clock.set,
    a "text" block that uses traced, and a "ts" block that imports "traced" from "@better-effect/core"
    Then only "RunContext" and the imported "traced" are found, each at its line of the markdown file

  Scenario: [V-14] export keys of published packages are checked (valid)
    Given a package with the export keys ".", "./types" and "./unstable", and an export "unstable_run"
    And a private package with the export key "./unstable"
    Then the keys "./types" and "./unstable" are found at their lines of package.json
    And "unstable_run" is found as an export
    And nothing of the private package is found

  Scenario: [V-15] an entry with an empty place list is for review only (valid)
    Given "UnsupportedError" banned with an empty "where" and a source that declares that class
    Then the file is accepted, the table says "review only", nothing is found and the run prints "1 entries are review only"

  Scenario: [V-16] an allow entry tolerates a name in one file until its last day (valid and invalid)
    Given the spec source "core.d.ts" declares "RunContext" and an allow entry for that file and name expires on 2026-12-31
    When the check runs on 2026-12-02 or on 2026-12-31
    Then it exits 0 and warns "warning: vocabulary allow entry 0 (<path>) tolerates RunContext until 2026-12-31: Drive edit" (DL-152)
    And an entry that lists another name tolerates nothing, so it exits 1 with the finding
    And the same name in "schedule.d.ts" is reported, while the one in "core.d.ts" stays tolerated

  Scenario: [V-17] an expired allow entry fails the run (invalid)
    Given an allow entry that expired on 2026-12-01
    When the check runs on 2026-12-02
    Then it exits 1 with "vocabulary allow entry 0 expired on 2026-12-01"

  Scenario: [V-18] an allowed name without a finding is only a notice (valid)
    Given an allow entry that also lists a name which is found nowhere
    Then the check exits 0 and prints "notice: allow entry 0 name <name> matched nothing"

  Scenario Outline: [V-19] a malformed allow file stops the run (exceptional)
    Given an allow file with <defect>
    Then the check exits 2 and the message names the defect and, for an entry defect, the entry and the field

    Examples:
      | defect                   |
      | invalid JSON             |
      | an entry without "reason" |
      | a name with "*"          |
      | the path "docs/*.d.ts"   |
      | the date "31-12-2026"    |
      | the date "2026-02-30"    |
      | the date "2026-13-01"    |

  Scenario: [V-20] the vocabulary renders as one table (valid)
    Given two entries, one for review only
    Then the render is a "generated" line and a table "| Meaning | Name | Banned | Where | Decision |" with one row each
    And "Banned" lists the banned names and the pattern or "none", "Where" the places or "review only", "Decision" the ids
    And a "|" inside a cell is escaped

  Scenario: [V-21] a stale table fails until it is written again (invalid and valid)
    Given a committed "docs/naming/vocabulary-table.md" that differs from the render
    Then the check exits 1 with "docs/naming/vocabulary-table.md is stale: run node tools/scripts/vocabulary-check.ts --write"
    When it runs with "--write"
    Then the file equals the render and the check exits 0

  Scenario Outline: [V-22] the glossary copy of the table follows the g4Table setting (valid and invalid)
    Given a glossary whose "### Vocabulary table" is <state>, "same" aside from cell spaces, and "g4Table" <setting>
    Then the comparison says <state> and the check <outcome>

    Examples:
      | setting | state   | outcome                                                                                                              |
      | pending | absent  | exits 0 with 'notice: G4 has no "### Vocabulary table" yet: paste docs/naming/vocabulary-table.md into Drive G4 (#829)' |
      | pending | same    | exits 0 with 'notice: G4 mirrors the vocabulary table: set g4Table to "active" (#829)'                                 |
      | pending | differs | exits 1                                                                                                              |
      | active  | absent  | exits 1 with 'G4 has no "### Vocabulary table": it is required once g4Table is "active"'                              |
      | active  | same    | exits 0 with no glossary notice                                                                                      |
      | active  | differs | exits 1                                                                                                              |

  Scenario: [V-23] the repository passes its own check (valid)
    Given the repository
    When "node tools/scripts/vocabulary-check.ts" runs
    Then it exits 0 and prints "vocabulary: <n> names, 0 findings, <t> tolerated" and "<r> entries are review only"
    And it warns once per entry of the committed allow file, whose reasons each name an issue
    And its glossary notices agree with the committed "g4Table"

Unit tests are generated from this BDD description.
*/
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { devNull } from 'node:os';
import path from 'node:path';
import { execPath } from 'node:process';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';

import {
  checkG4,
  docOccurrences,
  findBanned,
  formatFinding,
  main,
  parseVocabulary,
  renderTable,
  specOccurrences,
  subpathOccurrences,
  surfaceOccurrences,
} from '../vocabulary-check.ts';
import type { Finding, Occurrence, Vocabulary } from '../vocabulary-check.ts';
import { createFixtureRoot, removeFixtureRoots } from './support/lint-api-root.ts';
import type { FixturePackage } from './support/lint-api-root.ts';

type Entry = Readonly<Record<string, unknown>>;

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const VOCABULARY = 'tools/scripts/vocabulary.json';
const ALLOW = 'tools/scripts/vocabulary-allow.json';
const TABLE = 'docs/naming/vocabulary-table.md';
const G4 = 'docs/architecture/arc42/G4-glossary.md';
const SPECS = 'docs/architecture/specs/api-sources';
const INDEX = 'packages/demo/src/index.ts';
const TABLE_HEADER = '| Meaning | Name | Banned | Where | Decision |';

const RUN_OPTIONS: Entry = {
  meaning: 'the options of a run',
  name: 'RunOptions',
  banned: ['RunContext'],
  context: 'what a run receives',
  decision: 'Q59',
};
const DURATION_NAME = 'a unit-free name (timeout, detachGrace, retryAfter, idle)';
const DURATION: Entry = {
  meaning: 'a duration option or field',
  name: DURATION_NAME,
  banned: ['timeoutMs', 'detachGraceMs', 'retryAfterMs', 'idleMs'],
  bannedPattern: '[a-z](Ms|Millis|Milliseconds|Seconds|Secs)$',
  context: 'values are plain milliseconds',
  where: [{ kind: 'member' }, { kind: 'param' }],
  decision: 'DL-168',
};
const MCP_ERROR: Entry = {
  meaning: 'the MCP error for an unsupported request',
  name: 'McpUnsupportedError',
  banned: ['UnsupportedError'],
  context: 'MCP is a recipe',
  where: [],
  decision: 'Q71',
};

/** An entry that bans `banned` in the places `where` (the default places when left out). */
function entry(banned: string, where?: readonly Entry[], more: Entry = {}): Entry {
  return {
    meaning: `the meaning of ${banned}`,
    name: 'chosen',
    banned: [banned],
    context: 'a case',
    decision: 'DL-170',
    ...(where === undefined ? {} : { where }),
    ...more,
  };
}

/** A vocabulary text whose `decisions` map holds the ids that the entries cite. */
function V(entries: readonly Entry[], top: Entry = {}): string {
  const ids = entries.flatMap(({ decision }) =>
    typeof decision === 'string' ? decision.split(',') : [],
  );
  const decisions = Object.fromEntries(
    ids
      .map((id) => id.trim())
      .filter((id) => id !== '')
      .map((id) => [id, `decision ${id}`]),
  );
  return JSON.stringify({ version: 1, g4Table: 'pending', decisions, entries, ...top });
}

function writeFiles(root: string, files: Readonly<Record<string, string>>): void {
  for (const [relative, content] of Object.entries(files)) {
    const file = path.join(root, relative);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
}

function git(root: string, args: readonly string[]): void {
  const done = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  if (done.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${done.stderr}`);
}

/** A temporary git repository with the given packages (a string is `src/index.ts`) and other files. */
function makeRoot(
  packages: Readonly<Record<string, string | FixturePackage>>,
  files: Readonly<Record<string, string>> = {},
): string {
  const root = createFixtureRoot(packages);
  writeFiles(root, files);
  git(root, ['init', '-q']);
  git(root, ['add', '.']);
  return root;
}

interface CheckFiles {
  readonly vocabulary: string;
  readonly allow?: readonly Entry[] | string;
  readonly table?: string;
  readonly g4?: string;
  readonly files?: Readonly<Record<string, string>>;
}

/** A root that `main` can run on: clean unless `setup` says otherwise. */
function checkRoot(setup: CheckFiles): string {
  const allow = setup.allow ?? [];
  return makeRoot(
    { demo: 'export const ok = 1;\n' },
    {
      [VOCABULARY]: setup.vocabulary,
      [ALLOW]: typeof allow === 'string' ? allow : JSON.stringify(allow),
      [TABLE]: setup.table ?? renderTable(parseVocabulary(setup.vocabulary)),
      [G4]: setup.g4 ?? '# Glossary\n\n## Vocabulary\n',
      ...setup.files,
    },
  );
}

interface Run {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}

async function run(root: string, today = '2026-12-02', args: readonly string[] = []): Promise<Run> {
  const out: string[] = [];
  const err: string[] = [];
  rs.spyOn(console, 'log').mockImplementation((...values: unknown[]) => {
    out.push(values.join(' '));
  });
  rs.spyOn(console, 'error').mockImplementation((...values: unknown[]) => {
    err.push(values.join(' '));
  });
  const code = await main(args, root, today);
  rs.restoreAllMocks();
  return { code, out: out.join('\n'), err: err.join('\n') };
}

function thrownBy(action: () => unknown): { readonly name: string; readonly message: string } {
  try {
    action();
  } catch (error) {
    if (error instanceof Error) return { name: error.name, message: error.message };
  }
  return { name: 'nothing thrown', message: '' };
}

function expectRejected(text: string, message: RegExp): void {
  const thrown = thrownBy(() => parseVocabulary(text));
  expect(thrown.name).toBe('VocabularyError');
  expect(thrown.message).toMatch(message);
}

function find(entries: readonly Entry[], occurrences: readonly Occurrence[]): readonly Finding[] {
  return findBanned(parseVocabulary(V(entries)), occurrences);
}

function inSurface(root: string, entries: readonly Entry[]): readonly Finding[] {
  return find(entries, surfaceOccurrences(root));
}

function places(findings: readonly Finding[]): readonly string[] {
  return findings.map((found) => `${found.file}:${String(found.line)} ${found.name}`);
}

/** The line, counted from 1, of the first line of `text` that holds `part`. */
function lineOf(text: string, part: string): number {
  return text.split('\n').findIndex((line) => line.includes(part)) + 1;
}

/** The table rows of a markdown text as trimmed cells; `\|` stays inside its cell. */
function rows(text: string): readonly (readonly string[])[] {
  return text
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .map((line) =>
      line
        .split(/(?<!\\)\|/u)
        .slice(1, -1)
        .map((cell) => cell.trim()),
    );
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readRepo(file: string): string {
  return readFileSync(path.join(REPO_ROOT, file), 'utf8');
}

/** The 41 seed rows of the plan as `name: ids`. */
const SEED: readonly string[] =
  `airlock: DL-05 DL-72; TimeoutLimitError: DL-144 Q51; asResult: DL-153;
retryOnError: DL-156; retryIf: DL-156; @better-effect/core: DL-166; ${DURATION_NAME}: DL-168;
KeyValueStore: DL-171 Q69; fromCallback: DL-174; experimental: DL-179; withSpan: Q53 Q99; unwrap: Q52;
memo: Q54; Topic: Q55; Channel: Q56; Gate: Q57; Ok, Err, ok(), err(), 'failure': Q58; RunOptions: Q59;
map: Q60; jitter: Q62; assertOk: Q64; assertFailure: Q64; setTime: Q65; whenEmpty: Q66; delete: Q67;
generateText, generateObject, streamText: Q70; McpUnsupportedError: Q71; McpLimitError: Q71;
McpValidationError: Q71; toTool: Q72; toMcpTool: Q72; IoErrorKind: Q73b; DatagramSocketFailure: Q73c;
GeolocationFailure: Q73d; toGeolocationFailure: Q73d; DnsError: Q73e; toDnsError: Q73e;
AsymmetricAlgorithm: Q74; JwsAlgorithm: Q74; RegisteredClaims: Q74; WorkloadIdentityOptions: Q74`.split(
    /;\s+/u,
  );

/**
 * Keeps every git call of a case, in this process or in a child, in the repository of its working
 * directory: no inherited `GIT_*` variable (a run inside a git hook cannot stage into or read from the
 * caller's repository) and no global or system git configuration.
 */
function isolateGit(): void {
  for (const name of Object.keys(process.env)) {
    if (name.startsWith('GIT_')) rs.stubEnv(name, undefined);
  }
  rs.stubEnv('GIT_CONFIG_GLOBAL', devNull);
  rs.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
}

beforeEach(() => {
  isolateGit();
});

afterEach(() => {
  rs.restoreAllMocks();
  rs.unstubAllEnvs();
  removeFixtureRoots();
});

describe('vocabulary file', () => {
  it('[V-01] a valid vocabulary file is read in order (valid)', () => {
    const vocabulary = parseVocabulary(V([{ ...RUN_OPTIONS, decision: 'Q59, DL-170' }, DURATION]));

    expect(vocabulary.entries.map((item) => item.name)).toEqual(['RunOptions', DURATION_NAME]);
    expect(vocabulary.entries[0]?.decision).toEqual(['Q59', 'DL-170']);
    expect(vocabulary.entries[1]?.bannedPattern).toBeInstanceOf(RegExp);
    expect(vocabulary.entries[1]?.bannedPattern?.flags).toBe('u');
    expect(vocabulary.entries[0]?.where).toEqual([
      { kind: 'export' },
      { kind: 'class' },
      { kind: 'member' },
      { kind: 'param' },
    ]);
    expect(vocabulary.g4Table).toBe('pending');
    expect(parseVocabulary(V([RUN_OPTIONS], { g4Table: 'active' })).g4Table).toBe('active');
  });

  const broken = (change: Entry): string => V([RUN_OPTIONS, { ...DURATION, ...change }]);
  it.each([
    ['invalid JSON', '{', /json/iu],
    ['"version" 2', V([RUN_OPTIONS], { version: 2 }), /version/u],
    ['an entry without "meaning"', broken({ meaning: undefined }), /entry 1\b.*meaning/su],
    ['an entry without "name"', broken({ name: undefined }), /entry 1\b.*name/su],
    ['an entry without "banned"', broken({ banned: undefined }), /entry 1\b.*banned/su],
    ['an entry without "decision"', broken({ decision: undefined }), /entry 1\b.*decision/su],
    ['"banned" that is not a string list', broken({ banned: [7] }), /entry 1\b.*banned/su],
    ['the pattern "(("', broken({ bannedPattern: '((' }), /entry 1\b.*bannedPattern/su],
    [
      'the decision id "DL5"',
      broken({ decision: 'DL5' }),
      /entry 1\b.*decision|decision.*entry 1\b/su,
    ],
    ['no "g4Table"', V([RUN_OPTIONS], { g4Table: undefined }), /g4Table/u],
    ['"g4Table" "on"', V([RUN_OPTIONS], { g4Table: 'on' }), /g4Table/u],
  ])('[V-02] a file with %s is rejected (invalid)', (_defect, text, message) => {
    expectRejected(text, message);
  });

  it('[V-03] two entries with one meaning are rejected (invalid)', () => {
    const twin = { ...DURATION, meaning: '  The Options of a RUN ' };

    expectRejected(
      V([RUN_OPTIONS, twin]),
      /duplicate meaning "\s*the options of a run\s*" at entries 0 and 1/iu,
    );
  });

  it('[V-04] the decision ids and the entries must match (invalid)', () => {
    expectRejected(V([RUN_OPTIONS], { decisions: {} }), /unknown decision id Q59 in entry 0/u);
    expectRejected(
      V([RUN_OPTIONS], { decisions: { Q59: 'used', Q60: 'unused' } }),
      /unused decision id Q60/u,
    );
  });

  it.each([
    [
      "the quoted name 'TimeoutError' banned for members only",
      entry("'TimeoutError'", [{ kind: 'member' }]),
      /banned name .?TimeoutError.? in entry 0 can match no scope/u,
    ],
    [
      'the name "@better-effect/core/types" banned with no subpath place',
      entry('@better-effect/core/types', [{ kind: 'export' }]),
      /banned name .?@better-effect\/core\/types.? in entry 0 can match no scope/u,
    ],
    ['a place of the unknown kind "flag"', entry('x', [{ kind: 'flag' }]), /flag|kind/u],
  ])('[V-05] an entry with %s is rejected (invalid)', (_defect, item, message) => {
    expectRejected(V([item]), message);
  });

  it('[V-06] the committed vocabulary holds the seed of decided names (valid)', () => {
    const text = readRepo(VOCABULARY);
    const vocabulary: Vocabulary = parseVocabulary(text);
    const cited = (item: Vocabulary['entries'][number]): boolean =>
      item.decision.length > 0 && item.decision.every((id) => id in vocabulary.decisions);
    const missing = SEED.filter((row) => {
      const at = row.lastIndexOf(': ');
      const ids = row.slice(at + 2).split(' ');
      return !vocabulary.entries.some(
        (item) => item.name === row.slice(0, at) && ids.every((id) => item.decision.includes(id)),
      );
    });

    expect(SEED).toHaveLength(41);
    expect(missing).toEqual([]);
    expect(vocabulary.entries.filter((item) => !cited(item))).toEqual([]);
  });
});

describe('finding names', () => {
  it('[V-08] banned declared names of the public surface are found (valid)', () => {
    const root = makeRoot({
      demo: [
        'export class RunContext {}',
        'export interface Opts { readonly timeoutMs?: number }',
        'export function go(retryAfterMs: number, o?: Opts): void {}',
        '',
      ].join('\n'),
    });
    const findings = inSurface(root, [RUN_OPTIONS, DURATION]);
    const duration = { file: INDEX, chosen: DURATION_NAME, decision: ['DL-168'] };

    expect(
      findings.map(({ file, line, name, chosen, decision }) => ({
        file,
        line,
        name,
        chosen,
        decision,
      })),
    ).toEqual([
      { file: INDEX, line: 1, name: 'RunContext', chosen: 'RunOptions', decision: ['Q59'] },
      { ...duration, line: 2, name: 'timeoutMs' },
      { ...duration, line: 3, name: 'retryAfterMs' },
    ]);
    expect(findings.slice(0, 1).map((found) => formatFinding(found))).toEqual([
      `${INDEX}:1: vocabulary RunContext: use RunOptions (Q59)`,
    ]);
  });

  it('[V-09] a banned name counts only for the owners of its entry (valid)', () => {
    const root = makeRoot({
      demo: [
        'export interface FakeClock { set(t: number): void }',
        'export interface Store { set(k: string): void }',
        'export interface TaskMap { remove(k: string): void }',
        'export interface TaskMapOptions { remove(k: string): void }',
        '',
      ].join('\n'),
    });
    const entries = [
      entry('set', [{ kind: 'member', of: ['FakeClock'] }]),
      entry('remove', [{ kind: 'member', of: ['TaskMap*'], except: ['TaskMapOptions'] }]),
    ];

    expect(places(inSurface(root, entries))).toEqual([`${INDEX}:1 set`, `${INDEX}:3 remove`]);
  });

  it('[V-10] an error class and its name tag are found separately (valid)', () => {
    const root = makeRoot({
      demo: [
        'declare function NamedError(tag: string): new <Fields>() => object;',
        "export class TimeoutError extends NamedError('TimeoutError')<{}> {}",
        "export type AbortName = 'TimeoutError' | 'AbortError';",
        '',
      ].join('\n'),
    });
    const findings = inSurface(root, [
      entry('TimeoutError', [{ kind: 'class' }, { kind: 'literal', of: ['*Error'] }]),
    ]);

    expect(findings.map((found) => `${String(found.line)} ${found.kind}`).toSorted()).toEqual([
      '2 class',
      '2 literal',
    ]);
  });

  it('[V-11] the pattern needs a lower-case letter before the unit, and allowed names stay legal (valid)', () => {
    const root = makeRoot({
      demo: [
        'export interface Opts { timeoutMs: number; ms: number; Seconds: number }',
        'export function wait(intervalSecs: number): void {}',
        '',
      ].join('\n'),
    });
    const occurrences = surfaceOccurrences(root);
    const names = (item: Entry): readonly string[] =>
      find([item], occurrences).map((found) => found.name);

    expect(names(DURATION)).toEqual(['timeoutMs', 'intervalSecs']);
    expect(names({ ...DURATION, allowed: ['timeoutMs'] })).toEqual(['intervalSecs']);
  });

  it('[V-12] every reachable declaration of every source entry is checked, for every package that reaches it (valid)', () => {
    const deep = makeRoot({
      demo: {
        files: {
          'src/index.ts': [
            'interface HiddenOpts { readonly idleMs: number }',
            'export function hidden(o: HiddenOpts): void {}',
            'interface A { b: B }',
            'interface B { a: A }',
            'export function cycle(a: A): void {}',
            'interface Level1 { next: Level2 }',
            'interface Level2 { next: Level3 }',
            'interface Level3 { next: Level4 }',
            'interface Level4 { readonly windowMs: number }',
            'export function start(o: Level1): void {}',
            '',
          ].join('\n'),
          'src/extra.ts': 'export class RunContext {}\n',
        },
        exports: { '.': './src/index.ts', './extra': './src/extra.ts' },
      },
    });

    expect(places(inSurface(deep, [DURATION, RUN_OPTIONS]))).toEqual([
      'packages/demo/src/extra.ts:1 RunContext',
      `${INDEX}:1 idleMs`,
      `${INDEX}:9 windowMs`,
    ]);
    for (const [owner, user] of [
      ['alpha', 'zeta'],
      ['zeta', 'alpha'],
    ] as const) {
      const root = makeRoot({
        [owner]: 'export interface Shared { readonly windowMs: number }\n',
        [user]: [
          `import type { Shared } from '../../${owner}/src/index.ts';`,
          'export function use(s: Shared): void {}',
          '',
        ].join('\n'),
      });
      const occurrences = surfaceOccurrences(root);
      const found = (only?: string): readonly string[] =>
        places(
          find(
            [
              entry('windowMs', [
                { kind: 'member', ...(only === undefined ? {} : { package: [only] }) },
              ]),
            ],
            occurrences,
          ),
        );
      const once = [`packages/${owner}/src/index.ts:1 windowMs`];

      expect([found('alpha'), found('zeta'), found(), found('other')]).toEqual([
        once,
        once,
        once,
        [],
      ]);
    }
  });

  it('[V-13] code blocks of documents are checked for declarations and imports (valid)', () => {
    const text = [
      '# Guide',
      '',
      '```ts',
      'class RunContext {}',
      "const failure = new Error('x');",
      'Effect.Queue;',
      'clock.set(1);',
      '```',
      '',
      '```text',
      'traced(op)',
      '```',
      '',
      '```ts',
      "import { traced } from '@better-effect/core';",
      '```',
      '',
    ].join('\n');
    const entries = [
      RUN_OPTIONS,
      entry('Error', [{ kind: 'class' }]),
      entry('Queue', [{ kind: 'export' }]),
      entry('set', [{ kind: 'member', of: ['FakeClock'] }]),
      entry('traced', [{ kind: 'export' }]),
    ];

    expect(places(find(entries, docOccurrences('docs/guide.md', text)))).toEqual([
      'docs/guide.md:4 RunContext',
      'docs/guide.md:15 traced',
    ]);
  });

  it('[V-14] export keys of published packages are checked (valid)', () => {
    const root = makeRoot({
      demo: {
        files: {
          'src/index.ts': 'export function unstable_run(): void {}\n',
          'src/types.ts': 'export const one = 1;\n',
          'src/unstable.ts': 'export const two = 2;\n',
        },
        exports: {
          '.': './src/index.ts',
          './types': './src/types.ts',
          './unstable': './src/unstable.ts',
        },
      },
      hidden: {
        files: { 'src/index.ts': 'export const three = 3;\n' },
        packageJson: {
          name: '@better-effect/hidden',
          private: true,
          exports: { './unstable': { '@better-effect/source': './src/index.ts' } },
        },
      },
    });
    const manifest = readFileSync(path.join(root, 'packages/demo/package.json'), 'utf8');
    const findings = find(
      [
        entry('@better-effect/demo/types', [{ kind: 'subpath' }]),
        entry('x', [{ kind: 'subpath' }, { kind: 'export' }], {
          banned: [],
          bannedPattern: '(^unstable_|/unstable(/|$))',
        }),
      ],
      [...subpathOccurrences(root), ...surfaceOccurrences(root)],
    );

    expect(
      findings
        .map((found) => `${found.kind} ${found.file}:${String(found.line)} ${found.name}`)
        .toSorted(),
    ).toEqual([
      `export ${INDEX}:1 unstable_run`,
      `subpath packages/demo/package.json:${String(lineOf(manifest, '"./types"'))} @better-effect/demo/types`,
      `subpath packages/demo/package.json:${String(lineOf(manifest, '"./unstable"'))} @better-effect/demo/unstable`,
    ]);
  });

  it('[V-15] an entry with an empty place list is for review only (valid)', async () => {
    const vocabulary = V([MCP_ERROR]);
    const root = checkRoot({
      vocabulary,
      files: { [INDEX]: 'export class UnsupportedError {}\n' },
    });

    expect(renderTable(parseVocabulary(vocabulary))).toContain('review only');
    expect(findBanned(parseVocabulary(vocabulary), surfaceOccurrences(root))).toEqual([]);
    const done = await run(root);
    expect(done.code).toBe(0);
    expect(done.out).toContain('1 entries are review only');
  });
});

const CORE_SPEC = `${SPECS}/core.d.ts`;
const OTHER_SPEC = `${SPECS}/schedule.d.ts`;
const DECLARES = 'export interface RunContext {}\n';
const TOLERANCE: Entry = {
  path: CORE_SPEC,
  names: ['RunContext'],
  reason: 'Drive edit',
  expires: '2026-12-31',
};
const WARNING = `warning: vocabulary allow entry 0 (${CORE_SPEC}) tolerates RunContext until 2026-12-31: Drive edit`;
const reported = (file: string): string => `${file}:1: vocabulary RunContext: use RunOptions (Q59)`;

function specRoot(
  allow: readonly Entry[] | string,
  more: Readonly<Record<string, string>> = {},
): string {
  return checkRoot({
    vocabulary: V([RUN_OPTIONS]),
    allow,
    files: { [CORE_SPEC]: DECLARES, ...more },
  });
}

describe('allow entries', () => {
  it('[V-16] an allow entry tolerates a name in one file until its last day (valid and invalid)', async () => {
    const root = specRoot([TOLERANCE]);
    expect(places(find([RUN_OPTIONS], specOccurrences(root)))).toEqual([
      `${CORE_SPEC}:1 RunContext`,
    ]);
    for (const today of ['2026-12-02', '2026-12-31']) {
      const done = await run(root, today);
      expect(done.code).toBe(0);
      expect(done.err).toContain(WARNING);
    }

    const other = await run(specRoot([{ ...TOLERANCE, names: ['Other'] }]));
    expect(other.code).toBe(1);
    expect(other.err).toContain(reported(CORE_SPEC));

    const second = await run(specRoot([TOLERANCE], { [OTHER_SPEC]: DECLARES }));
    expect(second.code).toBe(1);
    expect(second.err).toContain(reported(OTHER_SPEC));
    expect(second.err).not.toContain(reported(CORE_SPEC));
  });

  it('[V-17] an expired allow entry fails the run (invalid)', async () => {
    const done = await run(specRoot([{ ...TOLERANCE, expires: '2026-12-01' }]));

    expect(done.code).toBe(1);
    expect(done.err).toContain('vocabulary allow entry 0 expired on 2026-12-01');
  });

  it('[V-18] an allowed name without a finding is only a notice (valid)', async () => {
    const done = await run(specRoot([{ ...TOLERANCE, names: ['RunContext', 'Other'] }]));

    expect(done.code).toBe(0);
    expect(done.out).toContain('notice: allow entry 0 name Other matched nothing');
  });

  const bad = (change: Entry): string => JSON.stringify([TOLERANCE, { ...TOLERANCE, ...change }]);
  it.each([
    ['invalid JSON', '[', /json/iu],
    ['an entry without "reason"', bad({ reason: undefined }), /entry 1\b.*reason/su],
    ['a name with "*"', bad({ names: ['Run*'] }), /entry 1\b.*names/su],
    ['the path "docs/*.d.ts"', bad({ path: 'docs/*.d.ts' }), /entry 1\b.*path/su],
    ['the date "31-12-2026"', bad({ expires: '31-12-2026' }), /entry 1\b.*expires/su],
    ['the date "2026-02-30"', bad({ expires: '2026-02-30' }), /entry 1\b.*expires/su],
    ['the date "2026-13-01"', bad({ expires: '2026-13-01' }), /entry 1\b.*expires/su],
  ])(
    '[V-19] an allow file with %s stops the run (exceptional)',
    async (_defect, allow, message) => {
      const done = await run(specRoot(allow));

      expect(done.code).toBe(2);
      expect(done.err).toMatch(message);
    },
  );
});

const TWO: readonly Entry[] = [RUN_OPTIONS, { ...MCP_ERROR, context: 'a | b' }];

/** A glossary with the table under its heading; `cells` rewrites each table line. */
function glossary(table: string, cells: (line: string) => string): string {
  const lines = table.split('\n').filter((line) => line.startsWith('|'));
  return `# Glossary\n\n## Vocabulary\n\n### Vocabulary table\n\n${lines.map(cells).join('\n')}\n`;
}

const spaced = (line: string): string => line.replaceAll(' | ', '   |   ');
const changed = (line: string): string => line.replace('RunOptions', 'RunSettings');

describe('table', () => {
  it('[V-20] the vocabulary renders as one table (valid)', () => {
    const none = entry('x', undefined, { banned: [] });
    const text = renderTable(
      parseVocabulary(V([{ ...DURATION, meaning: 'a | b' }, MCP_ERROR, none])),
    );
    const [header, , duration, review, empty, ...rest] = rows(text);

    expect(text.split('\n')[0]).toMatch(/generated/iu);
    expect(header).toEqual(rows(TABLE_HEADER)[0]);
    expect(rest).toEqual([]);
    expect(duration?.[0]).toBe('a \\| b');
    expect(duration?.[1]).toContain(DURATION_NAME);
    expect(duration?.[2]).toContain('timeoutMs');
    expect(duration?.[2]).toContain('Seconds');
    expect(duration?.[3]).toContain('member');
    expect(duration?.[3]).toContain('param');
    expect(duration?.[4]).toContain('DL-168');
    expect(review?.[3]).toContain('review only');
    expect(empty?.[2]).toContain('none');
  });

  it('[V-21] a stale table fails until it is written again (invalid and valid)', async () => {
    const vocabulary = V([RUN_OPTIONS]);
    const root = checkRoot({ vocabulary, table: 'old\n' });

    const stale = await run(root);
    expect(stale.code).toBe(1);
    expect(stale.err).toContain(
      `${TABLE} is stale: run node tools/scripts/vocabulary-check.ts --write`,
    );
    await run(root, '2026-12-02', ['--write']);
    expect(readFileSync(path.join(root, TABLE), 'utf8')).toBe(
      renderTable(parseVocabulary(vocabulary)),
    );
    expect((await run(root)).code).toBe(0);
  });

  const BOOTSTRAP = `notice: G4 has no "### Vocabulary table" yet: paste ${TABLE} into Drive G4 (#829)`;
  const MIRRORS = 'notice: G4 mirrors the vocabulary table: set g4Table to "active" (#829)';
  const REQUIRED = 'G4 has no "### Vocabulary table": it is required once g4Table is "active"';
  it.each([
    ['pending', 'absent', 0, BOOTSTRAP],
    ['pending', 'same', 0, MIRRORS],
    ['pending', 'differs', 1, ''],
    ['active', 'absent', 1, REQUIRED],
    ['active', 'same', 0, ''],
    ['active', 'differs', 1, ''],
  ] as const)(
    '[V-22] g4Table %s with the glossary table %s (valid and invalid)',
    async (setting, state, code, message) => {
      const vocabulary = V(TWO, { g4Table: setting });
      const table = renderTable(parseVocabulary(vocabulary));
      const g4 = {
        absent: '# Glossary\n\n## Vocabulary\n',
        same: glossary(table, spaced),
        differs: glossary(table, changed),
      }[state];

      expect(checkG4(g4, table)).toBe(state);
      const done = await run(checkRoot({ vocabulary, g4 }));
      expect(done.code).toBe(code);
      expect(`${done.out}\n${done.err}`).toContain(message);
      if (code === 0 && message === '') expect(done.out).not.toContain('notice: G4');
    },
  );
});

describe('repository', () => {
  it('[V-23] the repository passes its own check (valid)', () => {
    const vocabulary: unknown = JSON.parse(readRepo(VOCABULARY));
    const allow: unknown = JSON.parse(readRepo(ALLOW));
    const entries: readonly unknown[] = Array.isArray(allow) ? allow : [];
    const done = spawnSync(execPath, ['tools/scripts/vocabulary-check.ts'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    });
    const notices = done.stdout.split('\n').filter((line) => line.startsWith('notice: G4'));
    const pending = isRecord(vocabulary) && vocabulary['g4Table'] === 'pending';

    expect(done.status).toBe(0);
    expect(done.stdout).toMatch(/^vocabulary: \d+ names, 0 findings, \d+ tolerated$/mu);
    expect(done.stdout).toMatch(/^\d+ entries are review only$/mu);
    expect(done.stderr.match(/^warning: vocabulary allow entry \d+ /gmu) ?? []).toHaveLength(
      entries.length,
    );
    expect(
      entries.filter((item) => !(isRecord(item) && /#\d+/u.test(String(item['reason'])))),
    ).toEqual([]);
    expect(notices).toHaveLength(pending ? 1 : 0);
  });
});
