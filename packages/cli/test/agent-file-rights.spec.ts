import {
  chmodSync,
  chownSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { run } from '@better-effect/core';
import { errorMessage } from '@better-effect/kernel/guards';
import { cancellation } from '@better-effect/kernel/internal';
import { afterEach, describe, expect, it } from '@rstest/core';
import { createTextLikeOp } from '../src/airlocks/node.ts';
import { runInit } from '../src/init/stage.ts';
import { nodeFs, nodeGit } from '../src/node-host.ts';
import type { Fs, Ports } from '../src/ports.ts';
import { abortablePorts } from '../src/upgrade/abort.ts';
import { acquirePlanWorkspace } from '../src/upgrade/workspace.ts';
import { valueOfOp } from './support/op-value.ts';

const STYLE = { importStyle: 'packages', extension: '.ts' } as const;
const OLD = '<!-- better-effect:start -->\nold text\n<!-- better-effect:end -->\n';
const PACKAGED = readFileSync(
  join(import.meta.dirname, '../skills/better-effect/SKILL.md'),
  'utf8',
);
const CLAUDE_SKILL = '.claude/skills/better-effect/SKILL.md';
const CODEX_SKILL = '.agents/skills/better-effect/SKILL.md';
const CURSOR_SKILL = '.cursor/skills/better-effect/SKILL.md';
const GEMINI_SKILL = '.gemini/skills/better-effect/SKILL.md';
const RULES = '# Private team rules\n';
const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { force: true, recursive: true });
});

function folderWith(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(join(tmpdir(), 'agent rights '));
  folders.push(root);
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), content);
  }
  return root;
}

function linkTo(root: string, target: string, path: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  symlinkSync(join(root, target), join(root, path));
}

const portsWith = (fs: Partial<Fs> = {}): Ports => ({
  exec: { run: async () => Promise.resolve({ code: 0, stdout: '', stderr: '' }) },
  fs: { ...nodeFs, ...fs },
  git: nodeGit,
  env: { PATH: '' },
});

const init = async (root: string, ports: Ports) => valueOfOp(runInit(root, ports, STYLE));
const textOf = (root: string, file: string): string => readFileSync(join(root, file), 'utf8');
const modeOf = (path: string): number => statSync(path).mode % 0o1000;
const note = (file: string, outcome: string): string => `init: agent file ${file} = ${outcome}`;
const fileLines = (lines: readonly string[]): readonly string[] =>
  lines.filter((line) => line.startsWith('init: agent file ')).toSorted();

const EDITS = [
  {
    edit: 'a new section',
    file: 'CLAUDE.md',
    text: RULES,
    link: undefined,
    notes: [note(CLAUDE_SKILL, 'written'), note('CLAUDE.md', 'section added')],
  },
  {
    edit: 'an updated section',
    file: 'CLAUDE.md',
    text: `${RULES}${OLD}`,
    link: undefined,
    notes: [note(CLAUDE_SKILL, 'written'), note('CLAUDE.md', 'section updated')],
  },
  {
    edit: 'a refreshed skill',
    file: CLAUDE_SKILL,
    text: OLD,
    link: undefined,
    notes: [note(CLAUDE_SKILL, 'section updated'), note('CLAUDE.md', 'written')],
  },
  {
    edit: 'a linked agent file',
    file: 'docs/team.md',
    text: RULES,
    link: 'CLAUDE.md',
    notes: [note(CLAUDE_SKILL, 'written'), note('CLAUDE.md', 'section added')],
  },
] as const;

const SHARED = [
  {
    name: 'claude-code',
    evidence: '.claude/settings.json',
    skill: CLAUDE_SKILL,
    agentFile: 'CLAUDE.md',
  },
  {
    name: 'cursor',
    evidence: '.cursor/settings.json',
    skill: CURSOR_SKILL,
    agentFile: 'AGENTS.md',
  },
  {
    name: 'gemini',
    evidence: '.gemini/settings.json',
    skill: GEMINI_SKILL,
    agentFile: 'GEMINI.md',
  },
] as const;

const OWN_SKILL = [
  ...SHARED,
  {
    name: 'codex',
    evidence: '.codex/config.toml',
    skill: CODEX_SKILL,
    agentFile: 'AGENTS.md',
  },
] as const;

describe('access rights of agent files', () => {
  for (const { edit, file, text, link, notes } of EDITS) {
    it(`[IAF-12] ${edit} keeps the access rights of the file`, async () => {
      for (const mode of [0o600, 0o640, 0o664]) {
        const root = folderWith({ '.claude/settings.json': '{}', [file]: text });
        if (link !== undefined) linkTo(root, file, link);
        chmodSync(join(root, file), mode);
        const { lines } = await init(root, portsWith());
        expect(fileLines(lines)).toStrictEqual(notes);
        expect(textOf(root, file)).not.toBe(text);
        expect(modeOf(join(root, file))).toBe(mode);
      }
    });
  }

  it('[IAF-22] an edited file keeps its group', async () => {
    const root = folderWith({ 'CLAUDE.md': RULES });
    const file = join(root, 'CLAUDE.md');
    const { uid, gid } = statSync(file);
    const group = (process.getgroups?.() ?? []).find((other) => other !== gid);
    expect(group).toBeDefined();
    chownSync(file, uid, group ?? gid);
    chmodSync(file, 0o640);
    await init(root, portsWith());
    expect(textOf(root, 'CLAUDE.md')).not.toBe(RULES);
    expect(statSync(file).gid).toBe(group);
    expect(modeOf(file)).toBe(0o640);
  });

  it('[IAF-13] a file whose access rights cannot be kept stays as it is', async () => {
    for (const createTextLike of [undefined, async () => Promise.resolve(false)]) {
      const root = folderWith({ 'CLAUDE.md': RULES });
      const { lines, stopped } = await init(root, portsWith({ createTextLike }));
      expect(stopped).toBeUndefined();
      expect(fileLines(lines)).toStrictEqual([
        note(CLAUDE_SKILL, 'written'),
        note('CLAUDE.md', 'kept (its access rights cannot be kept)'),
      ]);
      expect(textOf(root, 'CLAUDE.md')).toBe(RULES);
    }
  });

  it('[IAF-14] a failed create or rename stops the stage and leaves the old file alone', async () => {
    const refuse = async () => Promise.reject(new RangeError('disk full'));
    for (const broken of [{ createTextLike: refuse }, { rename: refuse }]) {
      const root = folderWith({ 'CLAUDE.md': RULES });
      chmodSync(join(root, 'CLAUDE.md'), 0o600);
      const { lines, stopped } = await init(root, portsWith(broken));
      expect(errorMessage(stopped?.cause)).toBe('disk full');
      expect(fileLines(lines)).toContain(note(CLAUDE_SKILL, 'written'));
      expect(textOf(root, 'CLAUDE.md')).toBe(RULES);
      expect(modeOf(join(root, 'CLAUDE.md'))).toBe(0o600);
      expect(readdirSync(root).filter((name) => name.includes('.be-tmp-'))).toStrictEqual([]);
      expect(textOf(root, CLAUDE_SKILL)).toBe(PACKAGED);
    }
  });

  it("[IAF-24] a rejected exclusive create leaves another writer's file alone", async () => {
    for (const competing of [false, true]) {
      const root = folderWith({ 'CLAUDE.md': RULES });
      const error = Object.assign(new Error(competing ? 'file exists' : 'create failed'), {
        code: competing ? 'EEXIST' : 'EIO',
      });
      const sentinel = "another writer's file";
      const created: string[] = [];
      const removed: string[] = [];
      const ports = portsWith({
        createTextLike: async (temp) => {
          created.push(temp);
          if (competing) writeFileSync(temp, sentinel, { flag: 'wx' });
          return Promise.reject(error);
        },
        remove: async (path) => {
          removed.push(path);
          await nodeFs.remove(path);
        },
      });

      const { stopped } = await init(root, ports);

      expect(created).toHaveLength(1);
      expect(stopped?.cause).toBe(error);
      expect(textOf(root, 'CLAUDE.md')).toBe(RULES);
      expect(removed).toStrictEqual([]);
      const [temp] = created;
      expect(temp).toBeDefined();
      if (competing && temp !== undefined) expect(readFileSync(temp, 'utf8')).toBe(sentinel);
    }
  });

  it('[IAF-15] the new file is private before its text is written', async () => {
    const root = folderWith({ 'model.md': RULES });
    chmodSync(join(root, 'model.md'), 0o640);
    const seen: number[] = [];
    const made = await run(
      createTextLikeOp(join(root, 'new.md'), 'text', join(root, 'model.md'), {
        writeContent: async (handle, text) => {
          seen.push((await handle.stat()).mode % 0o1000);
          await handle.writeFile(text, 'utf8');
        },
      }),
    );
    expect(made).toStrictEqual({ kind: 'ok', value: true });
    expect(seen).toStrictEqual([0o640]);
    expect(modeOf(join(root, 'new.md'))).toBe(0o640);
    expect(textOf(root, 'new.md')).toBe('text');
  });

  it('[IAF-16] an owner that cannot be kept gives false and leaves no file', async () => {
    const root = folderWith({});
    const made = await run(createTextLikeOp(join(root, 'new.md'), 'text', '/'));
    expect(made).toStrictEqual({ kind: 'ok', value: false });
    expect(readdirSync(root)).toStrictEqual([]);
  });

  it('[IAF-17] an upgrade that can be aborted edits a private file and keeps its rights', async () => {
    const root = folderWith({ 'CLAUDE.md': RULES });
    chmodSync(join(root, 'CLAUDE.md'), 0o600);
    const { lines } = await init(root, abortablePorts(portsWith(), cancellation().signal));
    expect(fileLines(lines)).toStrictEqual([
      note(CLAUDE_SKILL, 'written'),
      note('CLAUDE.md', 'section added'),
    ]);
    expect(modeOf(join(root, 'CLAUDE.md'))).toBe(0o600);
  });

  for (const [id, phase] of [
    ['IAF-20', 'create'],
    ['IAF-21', 'rename'],
  ] as const) {
    it(`[${id}] an abort during ${phase} leaves no private temporary file`, async () => {
      const root = folderWith({ 'CLAUDE.md': RULES });
      chmodSync(join(root, 'CLAUDE.md'), 0o600);
      const controller = cancellation();
      const { signal } = controller;
      const stop = new Error('stop');
      const created: string[] = [];
      const removed: string[] = [];
      const ports = portsWith({
        createTextLike: async (temp, content) => {
          writeFileSync(temp, content, { flag: 'wx', mode: 0o600 });
          created.push(temp);
          if (phase === 'create') controller.abort(stop);
          return Promise.resolve(true);
        },
        rename: async () => {
          controller.abort(stop);
          return Promise.reject(stop);
        },
        remove: async (temp) => {
          removed.push(temp);
          await nodeFs.remove(temp);
        },
      });

      const ended = await run(runInit(root, abortablePorts(ports, signal), STYLE), {}, { signal });

      expect(created).toHaveLength(1);
      expect(signal.reason).toBe(stop);
      expect(removed).toStrictEqual(created);
      expect(ended.kind === 'ok' ? ended.value.stopped?.cause : undefined).toBe(stop);
      expect(textOf(root, 'CLAUDE.md')).toBe(RULES);
      expect(modeOf(join(root, 'CLAUDE.md'))).toBe(0o600);
      expect(readdirSync(root).filter((name) => name.includes('.be-tmp-'))).toStrictEqual([]);
    });
  }

  it('[IAF-18] the plan copy creates a file with rights only inside the copy', async () => {
    const root = folderWith({ 'package.json': '{ "name": "sample" }\n' });
    const outside = folderWith({});
    await using workspace = await acquirePlanWorkspace(root, portsWith());
    const { fs } = workspace.ports;
    const model = join(workspace.root, 'package.json');
    const inside = join(workspace.root, 'new.md');
    expect(fs.createTextLike).toBeDefined();
    await expect(fs.createTextLike?.(inside, 'text', model)).resolves.toBe(true);
    await expect(fs.createTextLike?.(join(outside, 'new.md'), 'text', model)).rejects.toThrow(
      'plan: refused to write outside the copy',
    );
    expect(readdirSync(outside)).toStrictEqual([]);
  });
});

describe('skills of a harness that is not detected', () => {
  for (const { name, evidence, skill, agentFile } of SHARED) {
    it(`[IAF-19] ${name} keeps an agent file that is also the Codex skill`, async () => {
      for (const text of [RULES, PACKAGED]) {
        for (const target of [CODEX_SKILL, agentFile, 'docs/shared.md']) {
          const root = folderWith({ [evidence]: '{}', [target]: text });
          for (const path of [CODEX_SKILL, agentFile].filter((entry) => entry !== target)) {
            linkTo(root, target, path);
          }
          const { lines } = await init(root, portsWith());
          expect(fileLines(lines)).toStrictEqual([
            note(skill, 'written'),
            note(agentFile, 'kept (a skill and an agent file are the same file)'),
          ]);
          expect(textOf(root, target)).toBe(text);
        }
      }
    });
  }
});

describe('the skill of a detected harness', () => {
  for (const { name, evidence, skill, agentFile } of OWN_SKILL) {
    it(`[IAF-23] [regression] ${name} keeps an agent file that is its own skill`, async () => {
      for (const text of [RULES, PACKAGED]) {
        const root = folderWith({ [evidence]: '{}', [skill]: text });
        linkTo(root, skill, agentFile);
        const { lines } = await init(root, portsWith());
        expect(fileLines(lines)).toStrictEqual([
          note(skill, 'kept (a skill and an agent file are the same file)'),
          note(agentFile, 'kept (a skill and an agent file are the same file)'),
        ]);
        expect(textOf(root, skill)).toBe(text);
      }
    });
  }
});

it('[IAF-25] [regression] a standalone Codex project gets an agent section', async () => {
  const root = folderWith({ 'AGENTS.md': '' });
  const { stopped } = await init(root, portsWith());
  const agents = textOf(root, 'AGENTS.md');
  const start = '<!-- better-effect:start -->';
  const end = '<!-- better-effect:end -->';

  expect(stopped).toBeUndefined();
  expect(agents.split(start)).toHaveLength(2);
  expect(agents.split(end)).toHaveLength(2);
  expect(agents.startsWith(`${start}\n`)).toBe(true);
  expect(agents.endsWith(`\n${end}\n`)).toBe(true);
});
