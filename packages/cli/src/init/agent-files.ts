import { dirname, join } from 'node:path';
import { causeOf, op, panic } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { attempt } from '../airlocks/attempt.ts';
import { readPackageText } from '../airlocks/package-text.ts';
import { replaceKeepingRights } from '../atomic-write.ts';
import { HARNESS_ORDER, HARNESS_PROGRAM, detectHarness } from '../polish/launchers.ts';
import type { HarnessName } from '../polish.ts';
import type { Ports } from '../ports.ts';
import { isInside } from '../upgrade/guarded-ports.ts';
import { SECTION_END, SECTION_START, appendSection, replaceSection } from './agent-section.ts';
import { createFile, creatorOf } from './create-entries.ts';
import { fileExists } from './snapshot.ts';

export interface AgentFilesResult {
  readonly lines: readonly string[];
  readonly stopped?: { readonly cause: unknown };
}

interface AgentTarget {
  readonly evidence: readonly string[];
  readonly agentFile: string;
  readonly skillFolder: string;
}

interface Found {
  readonly name: HarnessName;
  readonly entries: readonly string[];
}

interface PlannedFile {
  readonly path: string;
  readonly whole: string;
  readonly section: string;
  readonly isSkill: boolean;
}

interface Existing {
  readonly path: string;
  readonly real: string | undefined;
}

interface Place {
  readonly cwd: string;
  readonly ports: Ports;
  readonly root: string | undefined;
}

// oxlint-disable-next-line @better-effect/no-repo-paths -- an agent file of the user project, not a file of this repository
const CLAUDE_FILE = 'CLAUDE.md';
// oxlint-disable-next-line @better-effect/no-repo-paths -- an agent file of the user project, not a file of this repository
const AGENTS_FILE = 'AGENTS.md';
const GEMINI_FILE = 'GEMINI.md';

const AGENT_TARGETS: Readonly<Record<HarnessName, AgentTarget>> = Object.freeze({
  'claude-code': Object.freeze({
    evidence: Object.freeze([CLAUDE_FILE, '.claude']),
    agentFile: CLAUDE_FILE,
    skillFolder: '.claude/skills',
  }),
  codex: Object.freeze({
    evidence: Object.freeze([AGENTS_FILE, '.codex']),
    agentFile: AGENTS_FILE,
    skillFolder: '.agents/skills',
  }),
  cursor: Object.freeze({
    evidence: Object.freeze(['.cursor']),
    agentFile: AGENTS_FILE,
    skillFolder: '.cursor/skills',
  }),
  gemini: Object.freeze({
    evidence: Object.freeze([GEMINI_FILE, '.gemini']),
    agentFile: GEMINI_FILE,
    skillFolder: '.gemini/skills',
  }),
});

const SKILL_FILE = 'better-effect/SKILL.md';
const SKILL_PATHS: readonly string[] = Object.freeze(
  HARNESS_ORDER.map((name) => `${AGENT_TARGETS[name].skillFolder}/${SKILL_FILE}`),
);

const POINTER_TEXT =
  'This project uses better-effect for operations with typed failures. Before you write or change an operation or an airlock, load the `better-effect` skill of this project. Run `better-effect check` after your edits and fix what it reports.';
const POINTER_SECTION = `${SECTION_START}\n## better-effect\n\n${POINTER_TEXT}\n${SECTION_END}`;

const NOT_FOUND_LINE = 'init: harness = not detected; no agent file written';
const STOPPED_LINE =
  'init: the agent files are not complete: the files above stay, and the next run adds the rest';

const kept = (reason: string): string => `kept (${reason})`;

function packagedSkill(): string {
  const read = readPackageText('@better-effect/cli', `skills/${SKILL_FILE}`, import.meta.url);
  return read.kind === 'ok' ? read.value : panic(causeOf(read));
}

const evidenceOf = (name: HarnessName, cwd: string, ports: Ports): Op<Found> =>
  op('evidenceOf')(async (ctx): Promise<Found> => {
    const entries: string[] = [];
    for (const entry of AGENT_TARGETS[name].evidence) {
      if (await ctx.use(fileExists(join(cwd, entry), ports))) entries.push(entry);
    }
    return { name, entries };
  });

function withoutSharedFile(found: readonly Found[]): readonly Found[] {
  if (!found.some(({ name }) => name === 'cursor')) return found;
  return found.filter(
    ({ name, entries }) => name !== 'codex' || entries.some((entry) => entry !== AGENTS_FILE),
  );
}

const harnessesOf = (cwd: string, ports: Ports): Op<readonly Found[]> =>
  op('harnessesOf')(async (ctx): Promise<readonly Found[]> => {
    const found: Found[] = [];
    for (const name of HARNESS_ORDER) {
      const harness = await ctx.use(evidenceOf(name, cwd, ports));
      if (harness.entries.length > 0) found.push(harness);
    }
    if (found.length > 0) return withoutSharedFile(found);
    const name = await ctx.use(detectHarness(ports, ports.env ?? {}));
    return name === undefined ? [] : [{ name, entries: [`${HARNESS_PROGRAM[name]} in PATH`] }];
  });

function plannedFiles(found: readonly Found[]): readonly PlannedFile[] {
  const skill = packagedSkill();
  const text = skill.replaceAll('\r\n', '\n');
  const skillSection = text.slice(
    text.indexOf(SECTION_START),
    text.indexOf(SECTION_END) + SECTION_END.length,
  );
  const files = new Map<string, PlannedFile>();
  for (const { name } of found) {
    const { agentFile, skillFolder } = AGENT_TARGETS[name];
    const skillPath = `${skillFolder}/${SKILL_FILE}`;
    files.set(skillPath, { path: skillPath, whole: skill, section: skillSection, isSkill: true });
    files.set(agentFile, {
      path: agentFile,
      whole: `${POINTER_SECTION}\n`,
      section: POINTER_SECTION,
      isSkill: false,
    });
  }
  return [...files.values()];
}

const nearestExisting = (path: string, ports: Ports): Op<Existing> =>
  op('nearestExisting')(async (ctx): Promise<Existing> => {
    const parent = dirname(path);
    if (parent !== path && !(await ctx.use(fileExists(path, ports)))) {
      return ctx.use(nearestExisting(parent, ports));
    }
    const resolve = ports.fs.realpath;
    return {
      path,
      real: resolve === undefined ? undefined : await resolve.call(ports.fs, path),
    };
  });

const createNew = (at: string, text: string, ports: Ports): Op<string> =>
  op('createNew')(async (ctx): Promise<string> => {
    const creator = creatorOf(ports.fs);
    if (creator === undefined) return kept('this file system cannot create a file');
    const isMade = await ctx.use(createFile(at, text, creator));
    return isMade ? 'written' : kept('a broken link or a new file is in its place');
  });

const editExisting = (at: string, file: PlannedFile, ports: Ports): Op<string> =>
  op('editExisting')(async (ctx): Promise<string> => {
    const text = await ports.fs.readText(at);
    if (text.includes('\uFFFD') || text.includes('\0')) return kept('it is not UTF-8 text');
    const edit = replaceSection(text, file.section);
    if (edit.kind === 'broken') return kept('its better-effect markers are broken');
    if (edit.kind === 'same') return 'unchanged';
    if (edit.kind === 'changed') {
      const replaced = await ctx.use(replaceKeepingRights(ports, at, edit.text));
      return replaced ? 'section updated' : kept('its access rights cannot be kept');
    }
    if (file.isSkill) return kept('it has no better-effect section, so it is your own skill');
    const replaced = await ctx.use(
      replaceKeepingRights(ports, at, appendSection(text, file.section)),
    );
    return replaced ? 'section added' : kept('its access rights cannot be kept');
  });

const installFile = (file: PlannedFile, place: Place): Op<string> =>
  op('installFile')(async (ctx): Promise<string> => {
    const { cwd, ports, root } = place;
    const at = join(cwd, file.path);
    const { path, real } = await ctx.use(nearestExisting(at, ports));
    if (root === undefined || real === undefined) {
      return kept('containment cannot be verified');
    }
    if (!isInside(real, root)) return kept('a link leads out of the project');
    if (path !== at) return ctx.use(createNew(at, file.whole, ports));
    return ctx.use(editExisting(real, file, ports));
  });

const sharedSkillAndAgent = (
  cwd: string,
  ports: Ports,
  files: readonly PlannedFile[],
): Op<ReadonlySet<string>> =>
  op('sharedSkillAndAgent')(async (ctx): Promise<ReadonlySet<string>> => {
    const resolve = ports.fs.realpath;
    if (resolve === undefined) return new Set<string>();
    const checkedFiles: readonly PlannedFile[] = [
      ...files.filter((file) => !file.isSkill),
      ...SKILL_PATHS.map((path) => ({ path, whole: '', section: '', isSkill: true })),
    ];
    const byReal = new Map<string, PlannedFile[]>();
    for (const file of checkedFiles) {
      const at = join(cwd, file.path);
      if (!(await ctx.use(fileExists(at, ports)))) continue;
      const real = await resolve.call(ports.fs, at);
      const group = byReal.get(real);
      if (group === undefined) byReal.set(real, [file]);
      else group.push(file);
    }
    const shared = new Set<string>();
    for (const group of byReal.values()) {
      const mixesRoles = group.some((file) => file.isSkill) && group.some((file) => !file.isSkill);
      if (!mixesRoles) continue;
      for (const file of group) shared.add(file.path);
    }
    return shared;
  });

const writeAgentFiles = (cwd: string, ports: Ports, lines: string[]): Op<void> =>
  op('writeAgentFiles')(async (ctx): Promise<void> => {
    const found = await ctx.use(harnessesOf(cwd, ports));
    if (found.length === 0) {
      lines.push(NOT_FOUND_LINE);
      return;
    }
    for (const { name, entries } of found) {
      lines.push(`init: harness = ${name} (evidence: ${entries.join(', ')})`);
    }
    const files = plannedFiles(found);
    const root =
      ports.fs.realpath === undefined
        ? undefined
        : (await ctx.use(nearestExisting(cwd, ports))).real;
    for (const file of files) {
      const shared = await ctx.use(sharedSkillAndAgent(cwd, ports, files));
      const outcome = shared.has(file.path)
        ? kept('a skill and an agent file are the same file')
        : await ctx.use(installFile(file, { cwd, ports, root }));
      lines.push(`init: agent file ${file.path} = ${outcome}`);
    }
  });

export const installAgentFiles = (cwd: string, ports: Ports): Op<AgentFilesResult> =>
  op('installAgentFiles')(async (ctx): Promise<AgentFilesResult> => {
    const lines: string[] = [];
    const outcome = await attempt(async () => ctx.use(writeAgentFiles(cwd, ports, lines)));
    if (outcome.kind === 'ok') return { lines };
    lines.push(STOPPED_LINE);
    return { lines, stopped: { cause: causeOf(outcome) } };
  });
