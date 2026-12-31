import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { unreachable } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { GENERATED_BLOCKS, checkDrift, runCli, slugify } from '../render-migration-guide.ts';
import type { GuideInput } from '../render-migration-guide.ts';
import { loadInput } from '../render-guide-input.ts';
import { messageOf } from '@better-effect/tools-test-support/results';
import { assertOk } from '../../../packages/kernel/test/support/outcomes.ts';
import { guidePath, readOrEmpty, root } from './support/migration-guide.ts';
import { isRecordOrArray as isRecord } from '@better-effect/kernel/guards';

const llmsPath = path.join(root, 'docs/agent-guide/llms-migration.txt');

const MARKER_ORDER: readonly string[] = ['naming', 'rules', 'deviations', 'retired'];

async function loadLint(): Promise<{
  readonly input: GuideInput;
  readonly guideURLBase: string;
}> {
  const mappingModule: unknown = await import(
    pathToFileURL(path.join(root, 'packages/lint/src/mapping.ts')).href
  );
  const base = isRecord(mappingModule) ? mappingModule['GUIDE_URL_BASE'] : undefined;
  if (typeof base !== 'string') {
    return unreachable('lint export GUIDE_URL_BASE is not readable');
  }
  return {
    input: assertOk(await loadInput(root)),
    guideURLBase: base,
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
    'The bridge is temporary code that connects migrated files to files that still use the old library.',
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
    'Under `Files`, look for `SP-35` in the `Rules` column.',
    'It marks a schema check that can throw.',
    'If the check throws after migration, the exception becomes a defect instead of a validation issue.',
    "Review the polish loop's diff apart from the codemod's",
  ],
];
const APPROVED_POINTS: readonly string[] = [
  '1. **Keep the bridge short.** The bridge is temporary code that connects migrated files to files that still use the old library. Migrate leaf modules first and providers before consumers. Do not build a new feature on a call through the bridge; the bridge is there to be deleted.',
  '2. **Modernize one default at a time.** The codemod writes the old behaviour out, so keep those options until the tests are green, then change one in a separate commit. `all`, `race` and the airlock retry are decided defaults (DL-54, DL-59), but removing an explicit option is still a behaviour change: tests green before and after. Delete `retryOnError: false` airlock by airlock, only where the call is known safe to repeat, after an explicit safety review of that airlock and with tests green before and after. Without the option the airlock uses the default `isTransient` and retries a failure whose `transient` property is `true`; no lint rule checks that choice for you, so the review is yours.',
  "3. **Review generated recipes and rewritten tests.** A generated recipe is your code from the first commit: read `airlocks/main.ts` and the handler recipes once (exit codes, shutdown order, the defect report to the platform's error channel). A test the polish loop rewrote needs the same review as production code: check that it still fails when the behaviour it guards is broken, and never accept a weakened assertion.",
  "4. **Run the old clients' contract tests.** The low-confidence groups touch wire formats (RPC, AI parts, protobuf). Run the old clients' contract tests against the migrated server before merging. Search logs and client code for `_tag` too, because the codemod cannot see another repository.",
  "5. **Read the polish report first.** Start from the report, not the diff: read `Fallbacks` and `Marked idempotent, not proven` first. Under `Files`, look for `SP-35` in the `Rules` column. It marks a schema check that can throw. If the check throws after migration, the exception becomes a defect instead of a validation issue. Review the polish loop's diff apart from the codemod's, one batch at a time, like a pull request from a colleague.",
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

const DEVIATION_EXAMPLES: readonly (readonly [string, string])[] = [
  ['dv-14', 'airlock-no-retry'],
  ['dv-34', 'build-failure'],
  ['dv-35', 'error-name'],
  ['dv-36', 'unwrap-edge'],
  ['dv-37', 'named-op'],
  ['dv-38', 'idempotent-retry'],
];

function deviationsSection(guide: string): string {
  return guide.split('\n## deviations-touched\n')[1]?.split('\n## retired\n')[0] ?? '';
}

function defectTextLines(guide: string): readonly string[] {
  const section = guide.split('\n## error-handling\n')[1]?.split('\n## ')[0] ?? '';
  return section.split('\n').filter((line) => line.includes('`Cause.pretty(Cause.die(x))`'));
}

function ruleSection(guide: string, id: string): string {
  return guide.split(`\n### rule-${id}\n`)[1]?.split('\n### ')[0] ?? '';
}

describe('migration guide', () => {
  it('[MG-01] the guide file exists', () => {
    expect(existsSync(guidePath)).toBe(true);
    expect(readOrEmpty(guidePath).trim()).not.toBe('');
  });

  it('[MG-02] the four generated blocks are present, ordered and closed', () => {
    const guide = readOrEmpty(guidePath);
    expect(guide).not.toBe('');
    expect(GENERATED_BLOCKS).toStrictEqual(MARKER_ORDER);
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
    const findings = assertOk(checkDrift({ markdown: guide, llms: readOrEmpty(llmsPath), input }));
    expect(findings).toStrictEqual([]);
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
    expect(anchors.filter((anchor) => !slugs.has(anchor))).toStrictEqual([]);
  });

  it('[MG-05] every built migrate-from-effect rule has a rule-<id> heading', async () => {
    const guide = readOrEmpty(guidePath);
    expect(guide).not.toBe('');
    const { input } = await loadLint();
    const slugs = headingSlugs(guide);
    const anchors = builtRuleAnchors(input);
    expect(anchors.length).toBeGreaterThan(0);
    expect(anchors.filter((anchor) => !slugs.has(anchor))).toStrictEqual([]);
  });

  it('[MG-06] rule messages link into the guide file', async () => {
    const { input, guideURLBase } = await loadLint();
    expect(guideURLBase.endsWith('docs/migration/effect-to-better-effect.md')).toBe(true);
    const slugs = headingSlugs(readOrEmpty(guidePath));
    const links = [...new Set(input.mapping.map((entry) => `${guideURLBase}#${entry.anchor}`))];
    const dead = links.filter((link) => !slugs.has(link.slice(link.indexOf('#') + 1)));
    expect(dead).toStrictEqual([]);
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
      '`f1`',
      '`f2`',
      '`f3`',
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
    expect(messageOf(checkDrift({ markdown: broken, llms: '', input }))).toMatch(/rules/);
  });

  it('[MG-09] a hand-edited generated row is drift', async () => {
    const guide = readOrEmpty(guidePath);
    expect(guide).not.toBe('');
    const { input } = await loadLint();
    const edited = guide.replace(/(<!-- generated:naming -->\n(?:.*\n){2})\| /, '$1| hand-edited ');
    expect(edited).not.toBe(guide);
    const findings = assertOk(checkDrift({ markdown: edited, llms: '', input }));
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
    const findings = assertOk(checkDrift({ markdown: stripped, llms: '', input }));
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
    expect(enclosing).toStrictEqual([]);
    const openings = numberedPoints(bestPracticesSection(guide)).map(
      (point) => point.split('\n')[0] ?? '',
    );
    const numbers = openings.map((line) => TITLED_POINT.exec(line)?.[1]);
    expect(numbers).toStrictEqual(['1', '2', '3', '4', '5']);
  });

  it('[MG-14] each point says what to do and names its key terms', () => {
    const points = pointsOfGuide();
    expect(points).toHaveLength(5);
    for (const [position, point] of points.entries()) {
      const missing = (BEST_PRACTICE_TERMS[position] ?? []).filter((term) => !point.includes(term));
      expect(missing).toStrictEqual([]);
    }
    expect(points[1]).toMatch(/one (?:option|default) at a time|change one/);
    expect(points[1]).toMatch(/separate (?:change|commit)/);
  });

  it('[MG-15] the points never allow a weaker test, name a removed export, or send the reader to docs/architecture', () => {
    const points = pointsOfGuide();
    expect(points).toHaveLength(5);
    expect(points.map(onOneLine)).toStrictEqual(APPROVED_POINTS);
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
      expect(assertOk(checkDrift({ markdown, llms: readOrEmpty(llmsPath), input }))).toStrictEqual(
        [],
      );
    }
  });

  it('[MG-17] the deviations block has one row for each of DV-34 to DV-38', () => {
    const rows = deviationsSection(readOrEmpty(guidePath)).split('\n');
    const ids = rows.flatMap((row) => /^\| (DV-3[4-8]) \|/.exec(row)?.[1] ?? []);
    expect(ids).toStrictEqual(['DV-34', 'DV-35', 'DV-36', 'DV-37', 'DV-38']);
  });

  it('[MG-18] each example of a deviation stands under the heading of its id', () => {
    const section = deviationsSection(readOrEmpty(guidePath));
    for (const [id, topic] of DEVIATION_EXAMPLES) {
      const part = section.split(`\n### ${id}\n`)[1]?.split('\n### ')[0] ?? '';
      expect(part, id).toContain(`docs/migration/examples/${topic}/after.ts`);
    }
  });

  it('[MG-19] the text beside the table gives the current option names', () => {
    const section = deviationsSection(readOrEmpty(guidePath));
    const text = section.split('<!-- /generated:deviations -->')[1] ?? '';
    expect(text).toContain('`retryOnError: false`');
    expect(text).toContain("`onBuildFailure: 'keep'`");
    expect(text).toContain('a timeout alone always compiles');
    expect(text).not.toContain('retryFailedBuild');
    expect(text).not.toMatch(/\bretry: false/);
  });

  it('[MG-3762-1] the no-raw-library-call section tells the reader to give allow to forward-signal too', () => {
    const section = ruleSection(readOrEmpty(guidePath), 'no-raw-library-call');
    expect(section).toContain('`allow`');
    expect(section).toContain('give the same value to `forward-signal` as `noRawLibraryCall`');
  });

  it('[MG-3762-2][regression] the guide names noRawLibraryCall for forward-signal only while it names allow', () => {
    const guide = readOrEmpty(guidePath);
    const forwardSignal = ruleSection(guide, 'forward-signal');
    const rawLibraryCall = ruleSection(guide, 'no-raw-library-call');
    expect(forwardSignal).not.toBe('');
    expect(rawLibraryCall).not.toBe('');
    expect(forwardSignal.includes('`noRawLibraryCall`')).toBe(rawLibraryCall.includes('`allow`'));
  });

  it('[MG-1235-1] the guide names DV-47 for a check that can throw and lists its row', () => {
    const guide = readOrEmpty(guidePath);
    const naming = guide.split('\n').filter((line) => line.startsWith('| `Checks.canThrow` |'));
    expect(naming).toStrictEqual([
      '| `Checks.canThrow` | @better-effect/schema | inferred | medium | MG-09 | DV-47 |',
    ]);
    const rows = deviationsSection(guide).split('\n');
    const ids = rows.flatMap((row) => /^\| (DV-47) \|/.exec(row)?.[1] ?? []);
    expect(ids).toStrictEqual(['DV-47']);
  });

  it('[MG-531-1] the error-handling section gives the text of a defect as the lint rule writes it', async () => {
    const { input } = await loadLint();
    const rule = input.catalogue.find((row) => row.id === 'migrate-error-handling');
    const expression = /`[^`]+`/.exec(rule?.messages['autoDefectText']?.fix ?? '')?.[0] ?? '';
    expect(expression).toContain('instanceof Error');
    const lines = defectTextLines(readOrEmpty(guidePath));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(expression);
    expect(lines[0]).toContain('its stack, or its message when it has no stack');
  });

  it('[MG-531-2] the line says what to do when the thrown value is a call', () => {
    const line = defectTextLines(readOrEmpty(guidePath))[0] ?? '';
    expect(line).toContain('When `x` is a call');
    expect(line).toContain('store the value in a `const` first');
  });

  it('[MG-1557-1] the point on defaults names no source path of this repository', () => {
    const points = pointsOfGuide();
    expect(points).toHaveLength(5);
    expect(points[1]).not.toContain('packages/');
  });
});
