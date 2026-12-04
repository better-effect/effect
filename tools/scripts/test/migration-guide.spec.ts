/*
Feature: The Effect to better-effect migration guide is complete, in sync and executable
  The guide (docs/migration/effect-to-better-effect.md) holds the prose an agent needs after the
  codemod ran: the workflow (`better-effect upgrade`, `better-effect check`, exit codes), what is preserved (SP-01 to
  SP-10), the deviations touched, the fallbacks F1 to F3, the offline install and the router worked
  example. Its tables are generated between `<!-- generated:<name> -->` and
  `<!-- /generated:<name> -->` markers (naming, rules, deviations, retired). Every section that a
  mapping entry or a built migrate-from-effect rule points at has a heading, so the links in rule
  messages (`GUIDE_URL_BASE#anchor`) resolve.
  Each example topic lives in docs/migration/examples/<topic>/ with a before.txt (the Effect-style
  sketch, plain text in our own words, never an import of Effect) and an after.ts (real code that
  type-checks against the workspace packages and whose `scenario()` returns the observable log
  below). The guide embeds both sides of every example.

  Scenario: [MG-01] the guide file exists
    Given the repository
    Then docs/migration/effect-to-better-effect.md exists and is not empty

  Scenario: [MG-02] the four generated blocks are present, ordered and closed
    Given the guide
    Then the markers for naming, rules, deviations and retired each appear exactly once, opening before closing
    And the blocks appear in that order

  Scenario: [MG-03] the renderer check finds no drift and no missing anchor
    Given the real mapping, catalogue and deviation data
    When the drift check compares the guide with a fresh render
    Then it reports no finding
    And the renderer command line `--check` exits with 0

  Scenario: [MG-04] every mapping anchor is a heading
    Given every anchor named by an entry of the mapping table
    Then the guide has a heading whose GitHub slug equals the anchor

  Scenario: [MG-05] every built migrate-from-effect rule has a rule-<id> heading
    Given the built rules of the migrate-from-effect preset
    Then the guide has a heading `rule-<id>` for each of them

  Scenario: [MG-06] rule messages link into the guide file
    Given the guide URL base exported by the lint plugin
    Then it ends with the guide path
    And every mapping anchor yields a link `GUIDE_URL_BASE#anchor` that points at a heading

  Scenario: [MG-07] the prose sections are there
    Given the guide
    Then it explains `better-effect upgrade`, `better-effect check` and the exit codes
    And it names SP-01 and SP-10, the fallbacks F1, F2 and F3, and has the sections workflow, offline-install and pr55-worked-example

  Scenario: [MG-08] a missing marker is an error that names the block
    Given the guide with the closing marker of the rules block removed
    Then the drift check throws and the message names "rules"

  Scenario: [MG-09] a hand-edited generated row is drift
    Given the guide with one row of the naming block changed by hand
    Then the drift check reports a drift finding for the block "naming"

  Scenario: [MG-10] a removed heading is a missing anchor
    Given the guide with the heading of one mapping anchor removed
    Then the drift check reports a missing-anchor finding that names the anchor

  Scenario: [MG-11] retired names appear only in the retired block
    Given the guide
    Then "runOrThrow" and "fromPromise" occur inside the retired block
    And they occur nowhere else in the guide

  Scenario: [MG-12] the guide does not say that a removed rule id still works
    Given the guide
    Then it does not contain "stays registered as a deprecated alias"
    And its section rule-no-empty contains "`no-empty-catch` no longer exists" (owner decision Q23)
    And the same section says what to use instead: "`@better-effect/no-empty-catch` switches to the core rule `no-empty`"

  Scenario: [EX-01] every topic has a before text that does not import Effect
    Given the topics runners, promise-interop, race-any, timeout, fork-scope, retry, cache-memo, services-wire, cause-settle, clock and logging
    Then each before.txt exists, is not empty and has no import or require of "effect"

  Scenario: [EX-02] every after file uses a workspace package
    Given each after.ts
    Then it imports from at least one `@better-effect/` package

  Scenario: [EX-03] every after file type-checks against the workspace packages
    Given the examples tsconfig with paths to the workspace sources
    When tsc runs without emitting
    Then it exits with 0

  Scenario: [EX-04] running an after file gives the documented log
    Given each topic
    When its scenario runs
    Then the log equals the lines documented for the topic, covering the success and the failure path
    - runners: run returns ok 42 for a good id and an err Result tagged not-found for a bad id
    - promise-interop: the airlock maps a throw to a typed error and aborts the signal on cancel
    - race-any: race takes the first to finish, any the first success, and the losers are aborted
    - timeout: a quick op finishes, a slow op fails with Timeout carrying the limit
    - fork-scope: release runs after success and after failure
    - retry: a flaky op succeeds on the third attempt; a hopeless op gives up with its last error
    - cache-memo: a repeated key calls the function once; a new key calls it again
    - services-wire: services are built in dependency order and disposed in reverse
    - cause-settle: settle turns failure and success into values and never throws
    - clock: a fake clock starts at 0, moves by an exact step and fires what is due
    - logging: info and error lines are written in order with the failure text

  Scenario: [EX-05] a scenario is repeatable
    Given a topic whose scenario ran once
    When it runs a second time in the same process
    Then the log is identical, so no state leaks between runs

  Scenario: [EX-06] a scenario finishes without real waiting
    Given every topic
    Then each scenario resolves in under two seconds, so no real timers or network are used

  Scenario: [EX-07] the guide embeds both sides of every example
    Given the guide and each topic
    Then the guide contains the text of before.txt and the code of after.ts

Unit tests are generated from this BDD description.
*/
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { scenario as clockScenario } from '../../../docs/migration/examples/clock/after.ts';
import { scenario as cacheMemoScenario } from '../../../docs/migration/examples/cache-memo/after.ts';
import { scenario as causeSettleScenario } from '../../../docs/migration/examples/cause-settle/after.ts';
import { scenario as forkScopeScenario } from '../../../docs/migration/examples/fork-scope/after.ts';
import { scenario as loggingScenario } from '../../../docs/migration/examples/logging/after.ts';
import { scenario as promiseInteropScenario } from '../../../docs/migration/examples/promise-interop/after.ts';
import { scenario as raceAnyScenario } from '../../../docs/migration/examples/race-any/after.ts';
import { scenario as retryScenario } from '../../../docs/migration/examples/retry/after.ts';
import { scenario as runnersScenario } from '../../../docs/migration/examples/runners/after.ts';
import { scenario as servicesWireScenario } from '../../../docs/migration/examples/services-wire/after.ts';
import { scenario as timeoutScenario } from '../../../docs/migration/examples/timeout/after.ts';
import {
  GENERATED_BLOCKS,
  checkDrift,
  parseDeviations,
  runCli,
  slugify,
} from '../render-migration-guide.ts';
import type { GuideInput } from '../render-migration-guide.ts';

const root = path.resolve(import.meta.dirname, '../../..');
const guidePath = path.join(root, 'docs/migration/effect-to-better-effect.md');
const examplesDir = path.join(root, 'docs/migration/examples');
const llmsPath = path.join(root, 'docs/agent-guide/llms-migration.txt');

interface Example {
  readonly topic: string;
  readonly run: () => Promise<readonly string[]>;
  readonly expected: readonly string[];
}

const EXAMPLES: readonly Example[] = [
  {
    topic: 'runners',
    run: runnersScenario,
    expected: ['ok:42', 'err:not-found'],
  },
  {
    topic: 'promise-interop',
    run: promiseInteropScenario,
    expected: ['value:5', 'err:store-error:boom', 'aborted:true'],
  },
  {
    topic: 'race-any',
    run: raceAnyScenario,
    expected: ['race:fast', 'any:second', 'losers-aborted:true'],
  },
  {
    topic: 'timeout',
    run: timeoutScenario,
    expected: ['done:ok', 'timeout:50'],
  },
  {
    topic: 'fork-scope',
    run: forkScopeScenario,
    expected: ['acquire', 'use', 'release', 'acquire', 'use-failed', 'release'],
  },
  {
    topic: 'retry',
    run: retryScenario,
    expected: ['attempts:3', 'value:ok', 'attempts:3', 'gave-up:boom'],
  },
  {
    topic: 'cache-memo',
    run: cacheMemoScenario,
    expected: ['first:1', 'second:1', 'calls:1', 'other-key:2', 'calls:2'],
  },
  {
    topic: 'services-wire',
    run: servicesWireScenario,
    expected: ['db:ready', 'handler:42', 'disposed:handler,db'],
  },
  {
    topic: 'cause-settle',
    run: causeSettleScenario,
    expected: ['settled:err:bad', 'settled:ok:1', 'never-throws:true'],
  },
  {
    topic: 'clock',
    run: clockScenario,
    expected: ['t0:0', 't1:1000', 'fired:true'],
  },
  {
    topic: 'logging',
    run: loggingScenario,
    expected: ['info:started', 'error:failed:boom'],
  },
];

const MARKER_ORDER: readonly string[] = ['naming', 'rules', 'deviations', 'retired'];

function readOrEmpty(file: string): string {
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

async function loadLint(): Promise<{
  readonly input: GuideInput;
  readonly guideUrlBase: string;
}> {
  const mappingModule: unknown = await import(
    pathToFileURL(path.join(root, 'packages/lint/src/mapping.ts')).href
  );
  const catalogueModule: unknown = await import(
    pathToFileURL(path.join(root, 'packages/lint/src/catalogue.ts')).href
  );
  const mapping = isRecord(mappingModule) ? mappingModule['MAPPING'] : undefined;
  const base = isRecord(mappingModule) ? mappingModule['GUIDE_URL_BASE'] : undefined;
  const catalogue = isRecord(catalogueModule) ? catalogueModule['CATALOGUE'] : undefined;
  if (!Array.isArray(mapping) || !Array.isArray(catalogue) || typeof base !== 'string') {
    throw new Error('lint exports MAPPING, CATALOGUE and GUIDE_URL_BASE are not readable');
  }
  const deviations = parseDeviations(
    readFileSync(path.join(root, 'docs/architecture/arc42/effect-deviations.md'), 'utf8'),
  );
  return {
    input: { mapping, catalogue, deviations },
    guideUrlBase: base,
  };
}

function headingSlugs(markdown: string): Set<string> {
  const slugs = new Set<string>();
  let fenced = false;
  for (const line of markdown.split('\n')) {
    if (line.startsWith('```')) fenced = !fenced;
    if (fenced) continue;
    const match = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    const text = match?.[1];
    if (text !== undefined) slugs.add(slugify(text.replaceAll('`', '')));
  }
  return slugs;
}

const BEST_PRACTICES_HEADING = '## best-practices';
const POINT_START = /^ {0,2}\d+[.)](?:[ \t]|$)/;
const TITLED_POINT = /^(\d+)\. \*\*[^*]+\*\*(?:\s|$)/;
const TOP_LEVEL_HEADING = /^#{1,2} /;
const BEST_PRACTICE_TERMS: readonly (readonly string[])[] = [
  [
    'leaf modules',
    'providers before consumers',
    'Do not build a new feature on a call through the bridge',
  ],
  [
    'tests green before and after',
    '`all`',
    '`race`',
    '`retryOnError: false`',
    'Delete `retryOnError: false` airlock by airlock, only where the call is known safe to repeat, after an explicit safety review of that airlock',
    'Without the option the airlock uses the default `isTransient` and retries a failure whose `transient` property is `true`',
    'no lint rule checks that choice for you',
  ],
  [
    '`airlocks/main.ts`',
    'handler recipes',
    'polish loop',
    'still fails when the behaviour it guards is broken',
  ],
  [
    "Run the old clients' contract tests against the migrated server",
    'RPC',
    'AI parts',
    'protobuf',
  ],
  [
    'Start from the report, not the diff: read `Fallbacks` and `Marked idempotent, not proven` first',
    "Review the polish loop's diff apart from the codemod's",
  ],
];
const APPROVED_POINTS: readonly string[] = [
  '1. **Keep the bridge short.** Migrate leaf modules first and providers before consumers. Do not build a new feature on a call through the bridge; the bridge is there to be deleted.',
  '2. **Modernize one default at a time.** The codemod writes the old behaviour out, so keep those options until the tests are green, then change one in a separate commit. `all`, `race` and the airlock retry are decided defaults (DL-54, DL-59), but removing an explicit option is still a behaviour change: tests green before and after. Delete `retryOnError: false` airlock by airlock, only where the call is known safe to repeat, after an explicit safety review of that airlock and with tests green before and after. Without the option the airlock uses the default `isTransient` and retries a failure whose `transient` property is `true` (`packages/core/src/airlock.ts`); no lint rule checks that choice for you, so the review is yours.',
  "3. **Review generated recipes and rewritten tests.** A generated recipe is your code from the first commit: read `airlocks/main.ts` and the handler recipes once (exit codes, shutdown order, the defect report to the platform's error channel). A test the polish loop rewrote needs the same review as production code: check that it still fails when the behaviour it guards is broken, and never accept a weakened assertion.",
  "4. **Run the old clients' contract tests.** The low-confidence groups touch wire formats (RPC, AI parts, protobuf). Run the old clients' contract tests against the migrated server before merging. Search logs and client code for `_tag` too, because the codemod cannot see another repository.",
  "5. **Read the polish report first.** Start from the report, not the diff: read `Fallbacks` and `Marked idempotent, not proven` first; the accepted loss of parity SP-35 has no other trace. Review the polish loop's diff apart from the codemod's, one batch at a time, like a pull request from a colleague.",
];
const TEST_TALK = /\b(?:tests?|assertions?)\b/i;
const SENTENCE_BREAK = /(?<=[.!?])\s+/;
const GENERATED_PAIR = /<!-- generated:(\w+) -->[\s\S]*?<!-- \/generated:\1 -->/g;

function bestPracticesSection(guide: string): string {
  const lines = guide.split('\n');
  const start = lines.indexOf(BEST_PRACTICES_HEADING);
  if (start === -1) return '';
  const length = lines.slice(start + 1).findIndex((line) => TOP_LEVEL_HEADING.test(line));
  const end = length === -1 ? lines.length : start + 1 + length;
  const section = lines.slice(start, end);
  return section.join('\n');
}

function numberedPoints(section: string): readonly string[] {
  const lines = section.split('\n');
  const starts = lines.flatMap((line, index) => (POINT_START.test(line) ? [index] : []));
  return starts.map((start, position) => lines.slice(start, starts[position + 1]).join('\n'));
}

function pointsOfGuide(): readonly string[] {
  const points = numberedPoints(bestPracticesSection(readOrEmpty(guidePath)));
  return points.map((point) => point.replaceAll(/\s+/g, ' '));
}

function onOneLine(text: string): string {
  return text.replaceAll(/\s+/g, ' ').trim();
}

function leadOfSection(section: string): string {
  const lines = section.split('\n').slice(1);
  const first = lines.findIndex((line) => POINT_START.test(line));
  return onOneLine(lines.slice(0, Math.max(first, 0)).join('\n'));
}

function builtRuleAnchors(input: GuideInput): readonly string[] {
  return input.catalogue
    .filter((row) => row.status === 'built' && row.presets.includes('migrate-from-effect'))
    .map((row) => `rule-${row.id}`);
}

describe('migration guide', () => {
  it('[MG-01] the guide file exists', () => {
    expect(existsSync(guidePath)).toBe(true);
    expect(readOrEmpty(guidePath).trim()).not.toBe('');
  });

  it('[MG-02] the four generated blocks are present, ordered and closed', () => {
    const guide = readOrEmpty(guidePath);
    expect(guide).not.toBe('');
    expect(GENERATED_BLOCKS).toEqual(MARKER_ORDER);
    let previous = -1;
    for (const name of MARKER_ORDER) {
      const open = `<!-- generated:${name} -->`;
      const close = `<!-- /generated:${name} -->`;
      expect(guide.split(open).length - 1).toBe(1);
      expect(guide.split(close).length - 1).toBe(1);
      const start = guide.indexOf(open);
      expect(start).toBeGreaterThan(previous);
      expect(guide.indexOf(close)).toBeGreaterThan(start);
      previous = guide.indexOf(close);
    }
  });

  it('[MG-03] the renderer check finds no drift and no missing anchor', async () => {
    const guide = readOrEmpty(guidePath);
    expect(guide).not.toBe('');
    const { input } = await loadLint();
    const findings = checkDrift({ markdown: guide, llms: readOrEmpty(llmsPath), input });
    expect(findings).toEqual([]);
    const previous = process.cwd();
    process.chdir(root);
    try {
      expect(await runCli(['--check'])).toBe(0);
    } finally {
      process.chdir(previous);
    }
  });

  it('[MG-04] every mapping anchor is a heading', async () => {
    const guide = readOrEmpty(guidePath);
    expect(guide).not.toBe('');
    const { input } = await loadLint();
    const slugs = headingSlugs(guide);
    const anchors = [...new Set(input.mapping.map((entry) => entry.anchor))];
    expect(anchors.length).toBeGreaterThan(0);
    expect(anchors.filter((anchor) => !slugs.has(anchor))).toEqual([]);
  });

  it('[MG-05] every built migrate-from-effect rule has a rule-<id> heading', async () => {
    const guide = readOrEmpty(guidePath);
    expect(guide).not.toBe('');
    const { input } = await loadLint();
    const slugs = headingSlugs(guide);
    const anchors = builtRuleAnchors(input);
    expect(anchors.length).toBeGreaterThan(0);
    expect(anchors.filter((anchor) => !slugs.has(anchor))).toEqual([]);
  });

  it('[MG-06] rule messages link into the guide file', async () => {
    const { input, guideUrlBase } = await loadLint();
    expect(guideUrlBase.endsWith('docs/migration/effect-to-better-effect.md')).toBe(true);
    const slugs = headingSlugs(readOrEmpty(guidePath));
    const links = [...new Set(input.mapping.map((entry) => `${guideUrlBase}#${entry.anchor}`))];
    const dead = links.filter((link) => !slugs.has(link.slice(link.indexOf('#') + 1)));
    expect(dead).toEqual([]);
  });

  it('[MG-07] the prose sections are there', () => {
    const guide = readOrEmpty(guidePath);
    expect(guide).not.toBe('');
    for (const text of [
      'better-effect upgrade',
      'better-effect check',
      'exit code',
      'SP-01',
      'SP-10',
      'F1',
      'F2',
      'F3',
    ]) {
      expect(guide).toContain(text);
    }
    const slugs = headingSlugs(guide);
    for (const anchor of ['workflow', 'offline-install', 'pr55-worked-example']) {
      expect(slugs.has(anchor)).toBe(true);
    }
  });

  it('[MG-08] a missing marker is an error that names the block', async () => {
    const guide = readOrEmpty(guidePath);
    expect(guide).not.toBe('');
    const { input } = await loadLint();
    const broken = guide.replace('<!-- /generated:rules -->', '');
    expect(() => checkDrift({ markdown: broken, llms: '', input })).toThrow(/rules/);
  });

  it('[MG-09] a hand-edited generated row is drift', async () => {
    const guide = readOrEmpty(guidePath);
    expect(guide).not.toBe('');
    const { input } = await loadLint();
    const edited = guide.replace(/(<!-- generated:naming -->\n(?:.*\n){2})\| /, '$1| hand-edited ');
    expect(edited).not.toBe(guide);
    const findings = checkDrift({ markdown: edited, llms: '', input });
    expect(findings.some((f) => f.kind === 'drift' && f.block === 'naming')).toBe(true);
  });

  it('[MG-10] a removed heading is a missing anchor', async () => {
    const guide = readOrEmpty(guidePath);
    expect(guide).not.toBe('');
    const { input } = await loadLint();
    const anchor = input.mapping[0]?.anchor ?? '';
    expect(anchor).not.toBe('');
    const stripped = guide
      .split('\n')
      .filter((line) => !(/^#{1,6}\s/.test(line) && slugify(line.replace(/^#+\s+/, '')) === anchor))
      .join('\n');
    const findings = checkDrift({ markdown: stripped, llms: '', input });
    expect(findings.some((f) => f.kind === 'missing-anchor' && f.message.includes(anchor))).toBe(
      true,
    );
  });

  it('[MG-11] retired names appear only in the retired block', () => {
    const guide = readOrEmpty(guidePath);
    expect(guide).not.toBe('');
    const match = /<!-- generated:retired -->([\s\S]*?)<!-- \/generated:retired -->/.exec(guide);
    const inside = match?.[1] ?? '';
    const outside = guide.replace(match?.[0] ?? '', '');
    for (const name of ['runOrThrow', 'fromPromise']) {
      expect(inside).toContain(name);
      expect(outside).not.toContain(name);
    }
  });

  it('[MG-12] the guide does not say that a removed rule id still works', () => {
    const guide = readOrEmpty(guidePath);
    expect(guide).not.toBe('');
    expect(guide).not.toContain('stays registered as a deprecated alias');
    const section = /\n### rule-no-empty\n([\s\S]*?)(?=\n#{1,6} )/.exec(guide)?.[1] ?? '';
    expect(section).toContain('`no-empty-catch` no longer exists');
    expect(section).toContain(
      '`@better-effect/no-empty-catch` switches to the core rule `no-empty`',
    );
  });

  it('[MG-13] the best-practices section sits between fallbacks and the mapping groups and has five titled points', () => {
    const guide = readOrEmpty(guidePath);
    expect(guide).not.toBe('');
    expect(headingSlugs(guide).has('best-practices')).toBe(true);
    const fallbacks = guide.indexOf('\n## fallbacks\n');
    const section = guide.indexOf(`\n${BEST_PRACTICES_HEADING}\n`);
    const groups = guide.indexOf('\n# Sections by mapping group\n');
    expect(fallbacks).toBeGreaterThan(-1);
    expect(section).toBeGreaterThan(fallbacks);
    expect(groups).toBeGreaterThan(section);
    const enclosing = [...guide.matchAll(GENERATED_PAIR)].filter(
      (pair) => section > pair.index && section < pair.index + pair[0].length,
    );
    expect(enclosing).toEqual([]);
    const openings = numberedPoints(bestPracticesSection(guide)).map(
      (point) => point.split('\n')[0] ?? '',
    );
    const numbers = openings.map((line) => TITLED_POINT.exec(line)?.[1]);
    expect(numbers).toEqual(['1', '2', '3', '4', '5']);
  });

  it('[MG-14] each point says what to do and names its key terms', () => {
    const points = pointsOfGuide();
    expect(points).toHaveLength(5);
    points.forEach((point, position) => {
      const missing = (BEST_PRACTICE_TERMS[position] ?? []).filter((term) => !point.includes(term));
      expect(missing).toEqual([]);
    });
    expect(points[1]).toMatch(/one (?:option|default) at a time|change one/);
    expect(points[1]).toMatch(/separate (?:change|commit)/);
  });

  it('[MG-15] the points never allow a weaker test, name a removed export, or send the reader to docs/architecture', () => {
    const points = pointsOfGuide();
    expect(points).toHaveLength(5);
    expect(points.map(onOneLine)).toEqual(APPROVED_POINTS);
    const lead = leadOfSection(bestPracticesSection(readOrEmpty(guidePath)));
    expect(lead).not.toMatch(TEST_TALK);
    expect(lead.split(SENTENCE_BREAK)).toHaveLength(1);
    const text = points.join('\n');
    for (const forbidden of [
      'runOrThrow',
      'fromPromise',
      'docs/architecture',
      'no-unsafe-transient',
    ]) {
      expect(text).not.toContain(forbidden);
    }
  });

  it('[MG-16] [regression] the drift check reports nothing with or without the best-practices section', async () => {
    const guide = readOrEmpty(guidePath);
    expect(guide).not.toBe('');
    const { input } = await loadLint();
    const section = bestPracticesSection(guide);
    const without = section === '' ? guide : guide.replace(section, '');
    for (const markdown of [guide, without]) {
      expect(checkDrift({ markdown, llms: readOrEmpty(llmsPath), input })).toEqual([]);
    }
  });
});

describe('migration guide examples', () => {
  it('[EX-01] every topic has a before text that does not import Effect', () => {
    for (const { topic } of EXAMPLES) {
      const text = readOrEmpty(path.join(examplesDir, topic, 'before.txt'));
      expect(text.trim(), topic).not.toBe('');
      expect(/from\s+['"]effect|require\(\s*['"]effect|import\s+['"]effect/.test(text), topic).toBe(
        false,
      );
    }
  });

  it('[EX-02] every after file uses a workspace package', () => {
    for (const { topic } of EXAMPLES) {
      const code = readOrEmpty(path.join(examplesDir, topic, 'after.ts'));
      expect(/from\s+'@better-effect\/[a-z-]+'/.test(code), topic).toBe(true);
    }
  });

  it('[EX-03] every after file type-checks against the workspace packages', () => {
    const tsc = path.join(root, 'node_modules/typescript/bin/tsc');
    const run = (): string =>
      execFileSync(process.execPath, [tsc, '-p', path.join(examplesDir, 'tsconfig.json')], {
        cwd: root,
        encoding: 'utf8',
      });
    expect(run).not.toThrow();
  });

  for (const { topic, run, expected } of EXAMPLES) {
    it(`[EX-04] ${topic}: running the after file gives the documented log`, async () => {
      expect(await run()).toEqual(expected);
    });

    it(`[EX-05] ${topic}: a second run gives the same log`, async () => {
      const first = await run();
      expect(await run()).toEqual(first);
    });

    it(`[EX-06] ${topic}: the scenario finishes without real waiting`, async () => {
      const started = Date.now();
      await run();
      expect(Date.now() - started).toBeLessThan(2000);
    });

    it(`[EX-07] ${topic}: the guide embeds both sides`, () => {
      const guide = readOrEmpty(guidePath);
      expect(guide).not.toBe('');
      const before = readOrEmpty(path.join(examplesDir, topic, 'before.txt')).trim();
      const after = readOrEmpty(path.join(examplesDir, topic, 'after.ts')).trim();
      expect(before).not.toBe('');
      expect(guide).toContain(before);
      expect(guide).toContain(after);
    });
  }
});
