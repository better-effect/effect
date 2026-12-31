import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { errorMessage } from '@better-effect/kernel/guards';
import { afterEach, describe, expect, it } from '@rstest/core';
import { runInit } from '../src/init/stage.ts';
import { nodeFs, nodeGit } from '../src/node-host.ts';
import type { Fs } from '../src/ports.ts';
import { valueOfOp } from './support/op-value.ts';

const STYLE = { importStyle: 'packages', extension: '.ts' } as const;
const START = '<!-- better-effect:start -->';
const END = '<!-- better-effect:end -->';
const PACKAGED_SKILL = join(import.meta.dirname, '../skills/better-effect/SKILL.md');
const CLAUDE_SKILL = '.claude/skills/better-effect/SKILL.md';
const CODEX_SKILL = '.agents/skills/better-effect/SKILL.md';
const CURSOR_SKILL = '.cursor/skills/better-effect/SKILL.md';
const GEMINI_SKILL = '.gemini/skills/better-effect/SKILL.md';
const NOT_FOUND = 'init: harness = not detected; no agent file written';
const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { force: true, recursive: true });
});

function folderWith(files: Readonly<Record<string, string | Uint8Array>>): string {
  const root = mkdtempSync(join(tmpdir(), 'agent files '));
  folders.push(root);
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), content);
  }
  return root;
}

async function init(root: string, fs: Partial<Fs> = {}, path = '') {
  const ports = {
    exec: { run: async () => Promise.resolve({ code: 1, stdout: '', stderr: '' }) },
    fs: { ...nodeFs, ...fs },
    git: nodeGit,
    env: { PATH: path },
  };
  return valueOfOp(runInit(root, ports, STYLE));
}

const harnessLines = (lines: readonly string[]): readonly string[] =>
  lines.filter((line) => line.startsWith('init: harness = '));

const fileLines = (lines: readonly string[]): readonly string[] =>
  lines.filter((line) => line.startsWith('init: agent file ')).toSorted();

const note = (file: string, outcome: string): string => `init: agent file ${file} = ${outcome}`;

const keptNote = (file: string): unknown =>
  expect.stringMatching(
    new RegExp(`^init: agent file ${file.replaceAll('.', '\\.')} = kept \\(.+\\)$`, 'u'),
  );

const textOf = (root: string, file: string): string => readFileSync(join(root, file), 'utf8');

const treeOf = (root: string): readonly string[] =>
  readdirSync(root, { encoding: 'utf8', recursive: true })
    .filter((name) => name !== '.gitignore')
    .toSorted();

async function freshSection(): Promise<string> {
  const root = folderWith({ '.claude/settings.json': '{}' });
  await init(root);
  return textOf(root, 'CLAUDE.md');
}

function expectOneSection(text: string): void {
  expect(text.startsWith(`${START}\n`)).toBe(true);
  expect(text.endsWith(`\n${END}\n`)).toBe(true);
  expect(text.split(START)).toHaveLength(2);
  expect(text.split(END)).toHaveLength(2);
}

function expectPackagedSkill(root: string, file: string): void {
  expect(textOf(root, file)).toBe(readFileSync(PACKAGED_SKILL, 'utf8'));
}

const refusing = (isRefused: (path: string) => boolean): Partial<Fs> => ({
  exists: async (path) =>
    isRefused(path) ? Promise.reject(new RangeError('no access')) : nodeFs.exists(path),
});

describe('init agent files', () => {
  it('[IAF-01] [regression] a Claude Code project gets one section and the skill, and no AGENTS.md', async () => {
    const root = folderWith({ '.claude/settings.json': '{}' });
    const { lines, stopped } = await init(root);
    expect(harnessLines(lines)).toStrictEqual(['init: harness = claude-code (evidence: .claude)']);
    expect(fileLines(lines)).toStrictEqual([
      note(CLAUDE_SKILL, 'written'),
      note('CLAUDE.md', 'written'),
    ]);
    expect(stopped).toBeUndefined();
    expect(treeOf(root)).toStrictEqual([
      '.claude',
      '.claude/settings.json',
      '.claude/skills',
      '.claude/skills/better-effect',
      CLAUDE_SKILL,
      'CLAUDE.md',
    ]);
    expectOneSection(textOf(root, 'CLAUDE.md'));
    expect(textOf(root, 'CLAUDE.md')).not.toBe(`${START}\n${END}\n`);
    expectPackagedSkill(root, CLAUDE_SKILL);
  });

  it('[IAF-02] [regression] the text of an existing agent file stays and a second run changes nothing', async () => {
    const forms = [
      { before: '# Team\n\nOur rules', gap: '\n\n', eol: '\n' },
      { before: '# Team\n', gap: '\n', eol: '\n' },
      { before: '\uFEFF# Team\r\n', gap: '\r\n', eol: '\r\n' },
    ];
    for (const { before, gap, eol } of forms) {
      const root = folderWith({ 'CLAUDE.md': before });
      const first = await init(root);
      expect(fileLines(first.lines)).toStrictEqual([
        note(CLAUDE_SKILL, 'written'),
        note('CLAUDE.md', 'section added'),
      ]);
      const section = await freshSection();
      const expected = `${before}${gap}${section.replaceAll('\n', eol)}`;
      expect(textOf(root, 'CLAUDE.md')).toBe(expected);
      const second = await init(root);
      expect(fileLines(second.lines)).toStrictEqual([
        note(CLAUDE_SKILL, 'unchanged'),
        note('CLAUDE.md', 'unchanged'),
      ]);
      expect(textOf(root, 'CLAUDE.md')).toBe(expected);
    }
  });

  it('[IAF-03] [regression] an old section is replaced in its place', async () => {
    const root = folderWith({
      'CLAUDE.md': `# Team\n\n${START}\nold text\n${END}\n\nMore rules\n`,
    });
    const { lines } = await init(root);
    expect(fileLines(lines)).toStrictEqual([
      note(CLAUDE_SKILL, 'written'),
      note('CLAUDE.md', 'section updated'),
    ]);
    const section = await freshSection();
    expect(textOf(root, 'CLAUDE.md')).toBe(`# Team\n\n${section}\nMore rules\n`);
  });

  it('[IAF-04] [regression] a project with no harness gets no agent file and one note', async () => {
    const root = folderWith({ 'package.json': '{}' });
    const { lines, stopped } = await init(root);
    expect(harnessLines(lines)).toStrictEqual([NOT_FOUND]);
    expect(fileLines(lines)).toStrictEqual([]);
    expect(stopped).toBeUndefined();
    expect(treeOf(root)).toStrictEqual(['package.json']);
    expect(textOf(root, '.gitignore')).toBe('be-check.jsonl\n');
  });

  it('[IAF-05] [regression] file evidence wins over a harness program in PATH', async () => {
    const root = folderWith({ 'GEMINI.md': '' });
    const bin = folderWith({ claude: '' });
    const { lines } = await init(root, {}, bin);
    expect(harnessLines(lines)).toStrictEqual(['init: harness = gemini (evidence: GEMINI.md)']);
    expect(fileLines(lines)).toStrictEqual([
      note(GEMINI_SKILL, 'written'),
      note('GEMINI.md', 'section added'),
    ]);
    expect(treeOf(root)).toStrictEqual([
      '.gemini',
      '.gemini/skills',
      '.gemini/skills/better-effect',
      GEMINI_SKILL,
      'GEMINI.md',
    ]);
    expectPackagedSkill(root, GEMINI_SKILL);
  });

  it('[IAF-06] [regression] Cursor and Codex projects get their own skill folder, also on a second run', async () => {
    const cursor = folderWith({ '.cursor/rules.md': '', 'AGENTS.md': '' });
    const cursorLine = 'init: harness = cursor (evidence: .cursor)';
    const first = await init(cursor);
    expect(harnessLines(first.lines)).toStrictEqual([cursorLine]);
    expect(fileLines(first.lines)).toStrictEqual([
      note(CURSOR_SKILL, 'written'),
      note('AGENTS.md', 'section added'),
    ]);
    const tree = [
      '.cursor',
      '.cursor/rules.md',
      '.cursor/skills',
      '.cursor/skills/better-effect',
      CURSOR_SKILL,
      'AGENTS.md',
    ];
    expect(treeOf(cursor)).toStrictEqual(tree);
    const agents = textOf(cursor, 'AGENTS.md');
    expectOneSection(agents);
    const second = await init(cursor);
    expect(harnessLines(second.lines)).toStrictEqual([cursorLine]);
    expect(treeOf(cursor)).toStrictEqual(tree);
    expect(textOf(cursor, 'AGENTS.md')).toBe(agents);
    expectPackagedSkill(cursor, CURSOR_SKILL);
    const codex = folderWith({ 'AGENTS.md': '' });
    const third = await init(codex);
    expect(harnessLines(third.lines)).toStrictEqual([
      'init: harness = codex (evidence: AGENTS.md)',
    ]);
    expect(treeOf(codex)).toStrictEqual([
      '.agents',
      '.agents/skills',
      '.agents/skills/better-effect',
      CODEX_SKILL,
      'AGENTS.md',
    ]);
    expectPackagedSkill(codex, CODEX_SKILL);
  });

  it('[IAF-07] [regression] broken markers and the skill of a user keep their bytes', async () => {
    const broken = [
      `# Team\n${START}\nmine\n`,
      `${END}\nmine\n${START}\n`,
      `${START}\nmine\n${START}\nmore\n${END}\n`,
    ];
    for (const text of broken) {
      const root = folderWith({ 'CLAUDE.md': text });
      const { lines, stopped } = await init(root);
      expect(fileLines(lines)).toStrictEqual([
        note(CLAUDE_SKILL, 'written'),
        keptNote('CLAUDE.md'),
      ]);
      expect(stopped).toBeUndefined();
      expect(textOf(root, 'CLAUDE.md')).toBe(text);
    }
    const own = folderWith({ [CLAUDE_SKILL]: 'my own skill\n' });
    const { lines } = await init(own);
    expect(fileLines(lines)).toStrictEqual([keptNote(CLAUDE_SKILL), note('CLAUDE.md', 'written')]);
    expect(textOf(own, CLAUDE_SKILL)).toBe('my own skill\n');
  });

  it('[IAF-08] [regression] an agent file that is not UTF-8 keeps its bytes', async () => {
    const bytes = Uint8Array.from([0x23, 0x20, 0xff, 0xfe, 0x0a]);
    const root = folderWith({ 'CLAUDE.md': bytes });
    const { lines, stopped } = await init(root);
    expect(fileLines(lines)).toStrictEqual([note(CLAUDE_SKILL, 'written'), keptNote('CLAUDE.md')]);
    expect(stopped).toBeUndefined();
    expect([...readFileSync(join(root, 'CLAUDE.md'))]).toStrictEqual([...bytes]);
  });

  it('[IAF-09] [regression] a link in the project is followed and a link out of it is kept', async () => {
    const inside = folderWith({ 'AGENTS.md': '# Team\n' });
    symlinkSync('AGENTS.md', join(inside, 'CLAUDE.md'));
    const followed = await init(inside);
    expect(fileLines(followed.lines)).toStrictEqual([
      note(CODEX_SKILL, 'written'),
      note(CLAUDE_SKILL, 'written'),
      note('AGENTS.md', 'unchanged'),
      note('CLAUDE.md', 'section added'),
    ]);
    expect(textOf(inside, 'AGENTS.md')).toBe(`# Team\n\n${await freshSection()}`);
    expect(lstatSync(join(inside, 'CLAUDE.md')).isSymbolicLink()).toBe(true);

    const shared = folderWith({ 'notes.md': 'shared\n' });
    const root = folderWith({});
    symlinkSync(join(shared, 'notes.md'), join(root, 'CLAUDE.md'));
    symlinkSync(shared, join(root, '.claude'));
    const { lines, stopped } = await init(root);
    expect(fileLines(lines)).toStrictEqual([keptNote(CLAUDE_SKILL), keptNote('CLAUDE.md')]);
    expect(stopped).toBeUndefined();
    expect(textOf(shared, 'notes.md')).toBe('shared\n');
    expect(treeOf(shared)).toStrictEqual(['notes.md']);
  });

  it('[IAF-10] [regression] a failed write or probe stops the stage and is never "not detected"', async () => {
    const root = folderWith({ 'CLAUDE.md': '# Team\n' });
    const full: Partial<Fs> = {
      rename: async () => Promise.reject(new RangeError('disk full')),
    };
    const written = await init(root, full);
    expect(errorMessage(written.stopped?.cause)).toBe('disk full');
    expect(harnessLines(written.lines)).toStrictEqual([
      'init: harness = claude-code (evidence: CLAUDE.md)',
    ]);
    expect(written.lines).toContain(
      'init: the agent files are not complete: the files above stay, and the next run adds the rest',
    );
    expect(textOf(root, 'CLAUDE.md')).toBe('# Team\n');

    const other = folderWith({});
    const probed = await init(
      other,
      refusing((path) => path.endsWith('.codex')),
    );
    expect(errorMessage(probed.stopped?.cause)).toBe('no access');
    expect(harnessLines(probed.lines)).toStrictEqual([]);
    expect(existsSync(join(other, 'CLAUDE.md'))).toBe(false);
  });

  it('[IAF-11] [regression] a PATH folder that cannot be read is skipped', async () => {
    const root = folderWith({});
    const locked = folderWith({ claude: '' });
    const bin = folderWith({ gemini: '' });
    const fs = refusing((path) => path.startsWith(locked));
    const { lines, stopped } = await init(root, fs, locked);
    expect(stopped).toBeUndefined();
    expect(harnessLines(lines)).toStrictEqual([NOT_FOUND]);
    expect(existsSync(join(root, 'CLAUDE.md'))).toBe(false);
    const next = await init(root, fs, `${locked}${delimiter}${bin}`);
    expect(harnessLines(next.lines)).toStrictEqual([
      'init: harness = gemini (evidence: gemini in PATH)',
    ]);
    expect(fileLines(next.lines)).toStrictEqual([
      note(GEMINI_SKILL, 'written'),
      note('GEMINI.md', 'written'),
    ]);
    expectOneSection(textOf(root, 'GEMINI.md'));
    expectPackagedSkill(root, GEMINI_SKILL);
  });
});
