import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { run, settle } from '@better-effect/core';
import { afterAll, describe, expect, it, onTestFinished } from '@rstest/core';
import { decode } from '../src/index.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { VALIBOT_FIXTURE_SOURCE } from './airlocks/conformance-valibot-source.ts';
import {
  EXPECTED,
  readManifest,
  readReport,
  readSection,
  SUITE_FAMILIES,
  VALIBOT_EXPECTED,
  VALIBOT_V01,
  VALIBOT_VERSION,
} from './support/conformance-cases.ts';
import type { CaseSummary, ChildFamily, ChildReport, Family } from './support/conformance-cases.ts';
import { validator } from './support/validators.ts';

const CHILD_TIMEOUT_MS = 30_000;
const TYPECHECK_TIMEOUT_MS = 120_000;
const SCHEMA_DIR = join(import.meta.dirname, '..');
const CHILD_PATH = join(import.meta.dirname, 'support', 'conformance-child.ts');
const TSC_PATH = join(SCHEMA_DIR, '..', '..', 'node_modules', 'typescript-7', 'bin', 'tsc');
const NON_GENERATING = 'z.config({ jitless: true })';
const LABELS: Record<Family, string> = { zod: 'zod', 'zod-mini': 'zod/mini', valibot: 'valibot' };
const ENTRY_NAMES = ['decode', 'encode', 'codec', 'jsonSchema', 'ParseError', 'formatIssues'];

const TABLE: readonly (readonly [string, string, string, string])[] = [
  ['K01', 'D-32', '[regression] ', 'a matching object decodes to its value'],
  ['K02', 'D-32', '[regression] ', 'a transforming schema yields its output'],
  ['K03', 'DL-132', '[regression] ', 'a wrong object is a ParseError with the paths of its issues'],
  ['K04', 'DL-132', '[regression] ', 'rejected input stays out of the error'],
  ['K05', 'DL-132', '[regression] ', 'a throwing refinement is a defect'],
  ['K06', 'D-32', '[regression] ', 'an asynchronous refinement is awaited'],
  [
    'K07',
    'B-SchemaParser-schema04-01',
    '[regression] ',
    'building runs nothing, every run validates',
  ],
  [
    'K08',
    'B-SchemaParser-schema05-02',
    '[regression] ',
    'look-alike values pass through untouched',
  ],
  ['K09', 'B-SchemaParser-schema05-04', '[regression] ', 'ParseError through settle and run'],
  ['K10', 'B-SchemaParser-schema04-03', '[regression] ', 'a set of objects decodes to a new set'],
  [
    'K11',
    'B-SchemaParser-schema04-03',
    '[regression] ',
    'a set with a wrong member is a ParseError',
  ],
  ['K12', 'B-SchemaParser-schema04-02', '[regression] ', 'optional keys stay absent or stay'],
  ['K13', 'DL-132', '[regression] ', 'an already aborted run never calls the validator'],
  ['K14', 'PC-049', '[regression] ', 'encoding through a codec is a stable round trip'],
  ['K15', 'D-32', '[regression] ', 'a value that cannot be encoded is a ParseError'],
  ['K16', 'DL-132', '[regression] ', 'a throwing encode function is a defect'],
  ['K17', 'DL-132', '[regression] ', 'an abort during validation ends the run first'],
  ['K18', 'B-SchemaParser-schema05-02', '', 'a thenable output is not awaited'],
];

const MATRIX: readonly (readonly [string, Family, string])[] = SUITE_FAMILIES.flatMap((family) =>
  TABLE.map(
    ([id, source, label, title]) =>
      [`[${id}] [${source}] ${label}${family}: ${title}`, family, id] as const,
  ),
);

interface ChildOptions {
  readonly disallowCodegen: boolean;
  readonly setup?: string;
}

function runChild(family: ChildFamily, options: ChildOptions): ChildReport {
  const done = spawnSync(
    process.execPath,
    [
      ...(options.disallowCodegen ? ['--disallow-code-generation-from-strings'] : []),
      '--conditions=@better-effect/source',
      CHILD_PATH,
      family,
      ...(options.setup === undefined ? [] : ['--setup', options.setup]),
    ],
    {
      cwd: SCHEMA_DIR,
      encoding: 'utf8',
      timeout: CHILD_TIMEOUT_MS,
      env: { ...process.env, NODE_OPTIONS: '' },
    },
  );
  expect(done.status, done.stderr).toBe(0);
  return readReport(done.stdout);
}

const reports = new Map<string, ChildReport>();

let fixtureDir: string | undefined;

function valibotFixture(): string {
  if (fixtureDir === undefined) {
    mkdirSync(join(SCHEMA_DIR, 'out-tsc'), { recursive: true });
    fixtureDir = mkdtempSync(join(SCHEMA_DIR, 'out-tsc', 'conformance-valibot-'));
    writeFileSync(join(fixtureDir, 'schemas.ts'), VALIBOT_FIXTURE_SOURCE);
  }
  return join(fixtureDir, 'schemas.ts');
}

afterAll(() => {
  if (fixtureDir !== undefined) rmSync(fixtureDir, { recursive: true, force: true });
});

function sharedRun(family: Family, disallowCodegen: boolean): ChildReport {
  const key = `${family} ${String(disallowCodegen)}`;
  const known = reports.get(key);
  if (known !== undefined) return known;
  const report = runChild(family, {
    disallowCodegen,
    ...(family === 'valibot' ? { setup: valibotFixture() } : {}),
  });
  reports.set(key, report);
  return report;
}

function summaryOf(summaries: readonly CaseSummary[], id: string): CaseSummary | undefined {
  return summaries.find((entry) => entry.id === id);
}

function readme(): string {
  return readFileSync(join(SCHEMA_DIR, 'README.md'), 'utf8').replaceAll('\r\n', '\n');
}

function section(text: string, heading: string): string {
  const level = heading.indexOf(' ');
  const lines = text.split('\n');
  expect(lines, `README.md has no "${heading}" heading`).toContain(heading);
  const rest = lines.slice(lines.indexOf(heading) + 1);
  let fenced = false;
  const end = rest.findIndex((line) => {
    if (line.startsWith('```')) fenced = !fenced;
    const marks = /^(#+) /.exec(line)?.[1];
    return !fenced && marks !== undefined && marks.length <= level;
  });
  return rest.slice(0, end === -1 ? rest.length : end).join('\n');
}

function setupBlock(label: string): string {
  const under = section(section(readme(), '## Validators'), `### ${label}`);
  const blocks = [...under.matchAll(/^```ts\n([\s\S]*?)^```$/gm)];
  expect(blocks, `README.md needs exactly one ts block under "### ${label}"`).toHaveLength(1);
  return blocks[0]?.[1] ?? '';
}

function tableRows(text: string): string[][] {
  return text
    .split('\n')
    .filter((line) => line.trim().startsWith('|'))
    .map((line) =>
      line
        .trim()
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.replaceAll('`', '').trim()),
    );
}

function pinnedZod(): string {
  return readManifest(readFileSync(join(SCHEMA_DIR, 'package.json'), 'utf8')).devDependencies.zod;
}

describe('the case table without code generation', () => {
  it.each(MATRIX)(
    '%s',
    (_name, family, id) => {
      const expected = summaryOf(EXPECTED, id);
      expect(expected).toBeDefined();
      expect(summaryOf(sharedRun(family, true).summaries, id)).toEqual(expected);
    },
    CHILD_TIMEOUT_MS,
  );
});

describe('the code generation mode', () => {
  for (const family of SUITE_FAMILIES) {
    it(
      `[AC2] [B-SchemaParser-schema04-05] [regression] ${family}: forbidding code generation changes no result`,
      () => {
        const open = sharedRun(family, false);
        const banned = sharedRun(family, true);
        expect([open.codegen, banned.codegen]).toEqual(['allowed', 'blocked']);
        expect([open.jitless, banned.jitless]).toEqual([false, false]);
        expect(open.summaries).toEqual(banned.summaries);
      },
      CHILD_TIMEOUT_MS,
    );
  }

  it(
    '[AC4] [QS-59] [regression] a validator that generates code cannot pass the suite',
    () => {
      const report = runChild('codegen-fixture', { disallowCodegen: true });
      expect(report.codegen).toBe('blocked');
      expect(report.summaries).toHaveLength(1);
      const summary = summaryOf(report.summaries, 'K01');
      expect(summary).toMatchObject({ kind: 'defect', errorName: 'EvalError' });
      expect(summary).not.toEqual(summaryOf(EXPECTED, 'K01'));
    },
    CHILD_TIMEOUT_MS,
  );
});

describe('the README', () => {
  for (const family of SUITE_FAMILIES) {
    it(
      `[AC6] [Q-B-schema01-01] ${family}: the documented setup runs the whole table without code generation`,
      () => {
        const label = LABELS[family];
        const block = setupBlock(label);
        expect(block).toContain(`from '${label}'`);
        expect(block).toContain(NON_GENERATING);
        mkdirSync(join(SCHEMA_DIR, 'out-tsc'), { recursive: true });
        const dir = mkdtempSync(join(SCHEMA_DIR, 'out-tsc', 'conformance-setup-'));
        onTestFinished(() => {
          rmSync(dir, { recursive: true, force: true });
        });
        const setup = join(dir, 'setup.ts');
        writeFileSync(setup, block);
        const report = runChild(family, { disallowCodegen: true, setup });
        expect(report.codegen).toBe('blocked');
        expect(report.jitless).toBe(true);
        expect(report.summaries).toEqual(EXPECTED);
      },
      CHILD_TIMEOUT_MS,
    );
  }

  for (const family of SUITE_FAMILIES) {
    it(`[AC6] [Q-B-schema01-01] ${family}: the README lists the family, its version and its mode`, () => {
      const rows = tableRows(section(readme(), '## Validators')).filter(
        (cells) => cells[0] === LABELS[family],
      );
      expect(rows).toHaveLength(1);
      const row = (rows[0] ?? []).join(' | ');
      expect(row).toContain(pinnedZod());
      expect(row).toContain(NON_GENERATING);
    });
  }

  it('[AC6] [Q-B-schema01-01] the README drops the skeleton lines and names the real entry', () => {
    const text = readme();
    expect(text).not.toContain('Status: skeleton — no public API yet');
    expect(text).not.toContain('(empty)');
    const entry = tableRows(text).find((cells) => cells[0] === '@better-effect/schema');
    const contents = (entry ?? []).slice(1).join(' ');
    for (const name of ENTRY_NAMES) {
      expect(contents).toMatch(new RegExp(`\\b${name}\\b`));
    }
  });
});

describe('the Valibot family', () => {
  it(
    '[AC1] [B-SchemaParser-schema04-02] [regression] valibot: the shared table runs without code generation, with the K15 override and V01',
    () => {
      expect(sharedRun('valibot', true).summaries).toEqual(VALIBOT_EXPECTED);
    },
    CHILD_TIMEOUT_MS,
  );

  it(
    '[AC2] [B-SchemaParser-schema04-05] [regression] valibot: forbidding code generation changes no result',
    () => {
      const open = sharedRun('valibot', false);
      const banned = sharedRun('valibot', true);
      expect([open.codegen, banned.codegen]).toEqual(['allowed', 'blocked']);
      expect([open.jitless, banned.jitless]).toEqual([false, false]);
      expect(open.summaries).toEqual(banned.summaries);
    },
    CHILD_TIMEOUT_MS,
  );

  it('[AC3] [B-SchemaParser-schema04-02] [regression] valibot: an explicit undefined is a ParseError at the value path', () => {
    expect(summaryOf(sharedRun('valibot', true).summaries, 'V01')).toEqual(VALIBOT_V01);
  });

  it('[AC5] [B-SchemaParser-schema04-02] [regression] valibot: the schema package pins valibot exactly, as a dev dependency only', () => {
    const text = readFileSync(join(SCHEMA_DIR, 'package.json'), 'utf8');
    expect(readSection(text, 'devDependencies')['valibot']).toBe(VALIBOT_VERSION);
    for (const name of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
      expect(readSection(text, name)).not.toHaveProperty('valibot');
    }
  });

  it(
    '[AC5] [B-SchemaParser-schema04-02] [regression] valibot: the fixture typechecks under strict flags against the pinned package',
    () => {
      const dir = dirname(valibotFixture());
      const config = join(dir, 'tsconfig.fixture.json');
      writeFileSync(
        config,
        JSON.stringify({
          extends: '../../../../tsconfig.base.json',
          compilerOptions: {
            noEmit: true,
            types: ['node'],
            composite: false,
            declaration: false,
            declarationMap: false,
            emitDeclarationOnly: false,
            isolatedDeclarations: false,
            rootDir: '../../../..',
          },
          files: ['schemas.ts'],
        }),
      );
      const done = spawnSync(process.execPath, [TSC_PATH, '-p', config], {
        cwd: SCHEMA_DIR,
        encoding: 'utf8',
        timeout: TYPECHECK_TIMEOUT_MS,
      });
      expect(done.status, `${done.stdout}${done.stderr}`).toBe(0);
    },
    TYPECHECK_TIMEOUT_MS,
  );

  it('[AC6] [Q-B-schema01-01] valibot: the README lists the family, its version and its mode', () => {
    const rows = tableRows(section(readme(), '## Validators')).filter(
      (cells) => cells[0] === LABELS.valibot,
    );
    expect(rows).toHaveLength(1);
    const row = (rows[0] ?? []).join(' | ');
    expect(row).toContain(VALIBOT_VERSION);
    expect(row).toContain('No configuration required');
  });
});

describe('an abort after the result was chosen', () => {
  function abortingValidator(controller: AbortController) {
    return validator<unknown, string>(() => ({
      get value() {
        controller.abort(new Error('sentinel'));
        return 'ordinary';
      },
    }));
  }

  it('[AC7a] [DL-132] [regression] it does not change the result', async () => {
    const direct = abortController();
    const result = await run(
      decode(abortingValidator(direct))('in'),
      {},
      { signal: direct.signal },
    );
    expect(direct.signal.aborted).toBe(true);
    expect(result).toEqual({ kind: 'ok', value: 'ordinary' });
    const settled = abortController();
    const outcome = await run(
      settle(decode(abortingValidator(settled))('in')),
      {},
      { signal: settled.signal },
    );
    expect(settled.signal.aborted).toBe(true);
    expect(outcome).toEqual({ kind: 'ok', value: { kind: 'ok', value: 'ordinary' } });
  });
});
