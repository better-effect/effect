import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { run } from '@better-effect/kernel';
import { codexTarget } from '@better-effect/zf-harness-codex/otel';
import { SetupReport } from '@better-effect/zf-harness-contract/otel';
import type { OtelSetup } from '@better-effect/zf-harness-contract/otel';
import { SETUP_SYSTEM } from '@better-effect/zf-otel-setup';
import { afterEach, describe, expect, it } from '@rstest/core';

type Alias = 'none' | 'folder' | 'file';
type Keys = 'inside' | 'moved' | 'table';
type Records = 'one' | 'equal' | 'different';
type Outcome = 'removed' | 'moved' | 'conflict';
type Row = readonly [string, Alias, Keys, Records, Outcome];

const ROWS: readonly Row[] = Object.freeze([
  ['OLK-01', 'none', 'inside', 'one', 'removed'],
  ['OLK-02', 'none', 'inside', 'equal', 'removed'],
  ['OLK-03', 'none', 'inside', 'different', 'removed'],
  ['OLK-04', 'none', 'moved', 'one', 'moved'],
  ['OLK-05', 'none', 'moved', 'equal', 'moved'],
  ['OLK-06', 'none', 'moved', 'different', 'moved'],
  ['OLK-07', 'none', 'table', 'one', 'moved'],
  ['OLK-08', 'none', 'table', 'equal', 'moved'],
  ['OLK-09', 'none', 'table', 'different', 'moved'],
  ['OLK-10', 'folder', 'inside', 'one', 'removed'],
  ['OLK-11', 'folder', 'inside', 'equal', 'removed'],
  ['OLK-12', 'folder', 'inside', 'different', 'conflict'],
  ['OLK-13', 'folder', 'moved', 'one', 'moved'],
  ['OLK-14', 'folder', 'moved', 'equal', 'moved'],
  ['OLK-15', 'folder', 'moved', 'different', 'conflict'],
  ['OLK-16', 'folder', 'table', 'one', 'moved'],
  ['OLK-17', 'folder', 'table', 'equal', 'moved'],
  ['OLK-18', 'folder', 'table', 'different', 'conflict'],
  ['OLK-19', 'file', 'inside', 'one', 'removed'],
  ['OLK-20', 'file', 'inside', 'equal', 'removed'],
  ['OLK-21', 'file', 'inside', 'different', 'conflict'],
  ['OLK-22', 'file', 'moved', 'one', 'moved'],
  ['OLK-23', 'file', 'moved', 'equal', 'moved'],
  ['OLK-24', 'file', 'moved', 'different', 'conflict'],
  ['OLK-25', 'file', 'table', 'one', 'moved'],
  ['OLK-26', 'file', 'table', 'equal', 'moved'],
  ['OLK-27', 'file', 'table', 'different', 'conflict'],
]);

const START = '# >>> better-effect otel (pnpm setup-otel)';
const END = '# <<< better-effect otel';
const HEAD = ['[otel]', 'environment = "better-effect"'];
const LAST = 'log_user_prompt = true';
const MODEL = 'model = "x"\n\n';
const TEXTS: Readonly<Record<Keys, string>> = Object.freeze({
  inside: `${MODEL}${[START, ...HEAD, LAST, END].join('\n')}\n`,
  moved: `${MODEL}${[START, ...HEAD, END, LAST].join('\n')}\n`,
  table: `${MODEL}${[START, END, ...HEAD, LAST].join('\n')}\n`,
});
const SAVED = '[otel]\nenvironment = "mine"\n';
const OTHER = '[otel]\nenvironment = "yours"\n';
const WORDS: Readonly<Record<Outcome, string>> = Object.freeze({
  removed: 'changed: removed Codex [otel]',
  moved: 'outside its markers',
  conflict: 'saved settings differ',
});

type Change = 'remove' | 'enable';

const MODE_ROWS: readonly (readonly [string, Alias, Change])[] = Object.freeze([
  ['OLK-28', 'none', 'remove'],
  ['OLK-29', 'file', 'remove'],
  ['OLK-30', 'folder', 'remove'],
  ['OLK-31', 'none', 'enable'],
  ['OLK-32', 'file', 'enable'],
  ['OLK-33', 'folder', 'enable'],
]);
const PRIVATE = 0o600;

const homes: string[] = [];

function temp(): string {
  const made = realpathSync(mkdtempSync(path.join(tmpdir(), 'setup-otel-links.')));
  homes.push(made);
  return made;
}

function laid(home: string, alias: Alias, text: string): { real: string; link: string } {
  const real = path.join(home, 'real', 'config.toml');
  const link = path.join(home, 'link', 'config.toml');
  mkdirSync(path.dirname(real));
  writeFileSync(real, text);
  if (alias === 'folder') symlinkSync(path.dirname(real), path.dirname(link));
  else mkdirSync(path.dirname(link));
  if (alias === 'file') symlinkSync(real, link);
  if (alias === 'none') writeFileSync(link, text);
  return { real, link };
}

function setupOf(
  home: string,
  lines: string[],
  env: Readonly<Record<string, string>> = {},
): OtelSetup {
  const base = path.join(home, 'base');
  return {
    paths: {
      home,
      base,
      backups: path.join(base, 'backups'),
      prior: path.join(base, 'prior.json'),
      searchPath: '',
    },
    env,
    report: new SetupReport((line) => {
      lines.push(line);
    }),
    now: Date.parse('2026-12-20T10:00:00Z'),
    system: SETUP_SYSTEM,
  };
}

function recorded(
  setup: OtelSetup,
  files: { real: string; link: string },
  records: Records,
): string {
  const second = records === 'different' ? OTHER : SAVED;
  const entries: readonly (readonly [string, object])[] = [
    [files.link, { had: true, value: SAVED }],
    ...(records === 'one' ? [] : [[files.real, { had: true, value: second }] as const]),
  ];
  const text = `${JSON.stringify({ 'codex-block': Object.fromEntries(entries) })}\n`;
  mkdirSync(path.dirname(setup.paths.prior), { recursive: true });
  writeFileSync(setup.paths.prior, text);
  return text;
}

afterEach(() => {
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});

describe('[setup-otel-links] unit tests generated from this BDD description: Given a Codex config with our block, a link to its folder, a link to the file or no link, its keys inside the markers or moved outside them, and one record, two equal records or two different records, When the telemetry is removed, Then an intact block leaves each file with its own saved settings and every link stays, a setting outside the markers keeps every file and record with a failure line, and two names of one file with different saved settings keep them with a failure line (OLK-01 to OLK-27), and a remove or an enable keeps the mode 0600 of a plain file, a linked file and a file in a linked folder and keeps every link (OLK-28 to OLK-33), and a config that setup created is left as an empty file at its path, and as a link and an empty target after the person moved it behind a link, with its mode and no creation record left (OLK-34, OLK-35), and a created config that the config of another home links to is emptied too (OLK-36)', () => {
  for (const [id, alias, keys, records, outcome] of ROWS) {
    it(`[${id}] alias ${alias}, keys ${keys}, records ${records}: ${outcome} (${outcome === 'removed' ? 'valid' : 'invalid'})`, async () => {
      const home = temp();
      const files = laid(home, alias, TEXTS[keys]);
      const lines: string[] = [];
      const setup = setupOf(home, lines);
      const prior = recorded(setup, files, records);
      expect((await run(codexTarget.disable(setup))).kind).toBe('ok');
      expect(lines.join('\n')).toContain(WORDS[outcome]);
      expect(setup.report.failed).toBe(outcome !== 'removed');
      const isLink = (target: string): boolean => lstatSync(target).isSymbolicLink();
      expect([isLink(path.dirname(files.link)), isLink(files.link)]).toStrictEqual([
        alias === 'folder',
        alias === 'file',
      ]);
      const after = [files.link, files.real].map((file) => readFileSync(file, 'utf8'));
      const own = `${MODEL}${SAVED}`;
      const other = alias === 'none' && records === 'different' ? `${MODEL}${OTHER}` : own;
      const untouched = alias === 'none' && records === 'one';
      const kept = outcome !== 'removed';
      const cleaned = [own, untouched ? TEXTS[keys] : other];
      expect(after).toStrictEqual(kept ? [TEXTS[keys], TEXTS[keys]] : cleaned);
      const saved = readFileSync(setup.paths.prior, 'utf8');
      expect(saved === prior).toBe(kept);
      const left: unknown = JSON.parse(saved);
      const expectedLeft: unknown = kept ? JSON.parse(prior) : { 'codex-block': {} };
      expect(left).toStrictEqual(expectedLeft);
    });
  }

  for (const [id, alias, change] of MODE_ROWS) {
    it(`[${id}] alias ${alias}, ${change}: the mode 0600 and the links stay (valid)`, async () => {
      const home = temp();
      const files = laid(home, alias, change === 'remove' ? TEXTS.inside : MODEL);
      const edited = alias === 'none' ? files.link : files.real;
      chmodSync(edited, PRIVATE);
      const lines: string[] = [];
      const setup = setupOf(home, lines, { CODEX_HOME: path.dirname(files.link) });
      if (change === 'remove') recorded(setup, files, 'one');
      const action = change === 'remove' ? codexTarget.disable : codexTarget.enable;
      expect((await run(action(setup))).kind).toBe('ok');
      expect(setup.report.failed).toBe(false);
      expect(statSync(edited).mode & 0o777).toBe(PRIVATE);
      expect(lstatSync(path.dirname(files.link)).isSymbolicLink()).toBe(alias === 'folder');
      expect(lstatSync(files.link).isSymbolicLink()).toBe(alias === 'file');
      expect(readFileSync(edited, 'utf8').includes(START)).toBe(change === 'enable');
    });
  }

  for (const [id, moved] of [
    ['OLK-34', false],
    ['OLK-35', true],
  ] as const) {
    it(`[${id}] a created config ${moved ? 'now behind a file link' : 'at its path'} leaves no creation record (valid, exceptional)`, async () => {
      const home = temp();
      const file = path.join(home, 'link', 'config.toml');
      const real = path.join(home, 'real', 'config.toml');
      mkdirSync(path.dirname(file));
      mkdirSync(path.dirname(real));
      const lines: string[] = [];
      const setup = setupOf(home, lines, { CODEX_HOME: path.dirname(file) });
      await run(codexTarget.enable(setup));
      expect(readFileSync(setup.paths.prior, 'utf8')).toContain('"created"');
      chmodSync(file, PRIVATE);
      if (moved) {
        renameSync(file, real);
        symlinkSync(real, file);
      }
      expect((await run(codexTarget.disable(setup))).kind).toBe('ok');
      expect(setup.report.failed).toBe(false);
      expect(lstatSync(file).isSymbolicLink()).toBe(moved);
      expect(readFileSync(file, 'utf8').trim()).toBe('');
      expect(statSync(file).mode & 0o777).toBe(PRIVATE);
      const left: unknown = JSON.parse(readFileSync(setup.paths.prior, 'utf8'));
      expect(left).toStrictEqual({ 'codex-block': {} });
    });
  }

  it('[OLK-36] a created config that another home links to is emptied, and the link still resolves (exceptional)', async () => {
    const home = temp();
    const file = path.join(home, 'link', 'config.toml');
    const other = path.join(home, '.codex', 'config.toml');
    mkdirSync(path.dirname(file));
    mkdirSync(path.dirname(other));
    const lines: string[] = [];
    const setup = setupOf(home, lines, { CODEX_HOME: path.dirname(file) });
    await run(codexTarget.enable(setup));
    symlinkSync(file, other);
    expect((await run(codexTarget.disable(setup))).kind).toBe('ok');
    expect(setup.report.failed).toBe(false);
    expect(lstatSync(other).isSymbolicLink()).toBe(true);
    expect([existsSync(file), existsSync(other)]).toStrictEqual([true, true]);
    expect(readFileSync(other, 'utf8').trim()).toBe('');
    const left: unknown = JSON.parse(readFileSync(setup.paths.prior, 'utf8'));
    expect(left).toStrictEqual({ 'codex-block': {} });
  });
});
