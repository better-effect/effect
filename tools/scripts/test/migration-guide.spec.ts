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
