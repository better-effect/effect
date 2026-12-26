import { existsSync, globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';
import { REPOSITORY_ROOT } from '../src/index.ts';
import { branchBase } from './support/branch-base.ts';
import { commandProblems, toolCommandOf } from './support/process-commands.ts';
import type { CommandPlaces, ToolCommand } from './support/process-commands.ts';

const DOC = 'ai-sdlc/setup.md';
const SCRIPT = 'packages/tools/scan/src/main.ts';
const PLACES: CommandPlaces = {
  targets: new Map([['tools', ['lint', 'scan']]]),
  commands: [{ script: SCRIPT, args: ['--from', 'up/src', 'packages', 'tools', 'ze-factory'] }],
  scriptExists: (script) => script === SCRIPT,
};
const problemsOf = (text: string): readonly string[] => commandProblems(DOC, text, PLACES);

function read(file: string): string {
  return readFileSync(path.join(REPOSITORY_ROOT, file), 'utf8');
}

function targetsIn(
  file: string,
): readonly (readonly [string, Readonly<Record<string, unknown>>])[] {
  const parsed: unknown = JSON.parse(read(file));
  if (!isRecord(parsed) || typeof parsed['name'] !== 'string') return [];
  return [[parsed['name'], isRecord(parsed['targets']) ? parsed['targets'] : {}]];
}

function commandOf(target: unknown): readonly ToolCommand[] {
  const options = isRecord(target) ? target['options'] : undefined;
  const command = isRecord(options) ? options['command'] : undefined;
  const found = typeof command === 'string' ? toolCommandOf(command) : undefined;
  return found === undefined ? [] : [found];
}

function repositoryPlaces(): CommandPlaces {
  const files = [
    'tools/project.json',
    'packages/tools/*/project.json',
    'ze-factory/*/*/project.json',
  ];
  const projects = globSync(files, { cwd: REPOSITORY_ROOT }).flatMap(targetsIn);
  return {
    targets: new Map(projects.map(([name, targets]) => [name, Object.keys(targets)])),
    commands: projects.flatMap(([, targets]) => Object.values(targets).flatMap(commandOf)),
    scriptExists: (script) => existsSync(path.join(REPOSITORY_ROOT, script)),
  };
}

describe('the commands in the process files', () => {
  it('[PCMD-01] a command that names a known target, or passes the arguments of its target, has no problem', () => {
    expect(
      problemsOf('`pnpm nx run tools:scan` `pnpm nx run-many -t lint,scan -p tools`'),
    ).toStrictEqual([]);
    expect(
      problemsOf(`\`node ${SCRIPT} --from <main clone>/up/src packages tools ze-factory --more\``),
    ).toStrictEqual([]);
    expect(problemsOf('`pnpm nx run <project>:lint` and `pnpm nx run other:lint`')).toStrictEqual(
      [],
    );
  });

  it('[PCMD-02] a copy of a command that lacks an argument of its target names the argument', () => {
    expect(problemsOf(`x\n\`node ${SCRIPT} --from up/src packages tools\``)).toStrictEqual([
      `${DOC}:2: the target of ${SCRIPT} also passes: ze-factory`,
    ]);
  });

  it('[PCMD-03] a target or a script that does not exist is a problem', () => {
    expect(problemsOf('`pnpm nx run tools:gone`')).toStrictEqual([
      `${DOC}:1: the project tools has no target gone`,
    ]);
    expect(problemsOf('`pnpm nx run-many -t lint,gone -p tools`')).toHaveLength(1);
    expect(problemsOf('`node --conditions=@x/source tools/scripts/gone.ts --check`')).toStrictEqual(
      [`${DOC}:1: the script tools/scripts/gone.ts does not exist`],
    );
  });

  it('[PCMD-04] a text with no command has no problem', () => {
    expect(problemsOf('')).toStrictEqual([]);
    expect(toolCommandOf('git status')).toBeUndefined();
  });

  it('[PCMD-05] each process file that this branch changes names commands that exist, with the arguments of their targets', () => {
    const main = branchBase();
    expect(main.textOf('AGENTS.md').kind).toBe('text');
    const places = repositoryPlaces();
    expect(places.targets.get('tools')).toContain('changed-lint');
    const files = globSync('ai-sdlc/**/*.md', { cwd: REPOSITORY_ROOT });
    const problems = files.flatMap((file) => {
      const found = commandProblems(file, read(file), places);
      const base = found.length === 0 ? undefined : main.textOf(file);
      return base?.kind === 'text' && base.text === read(file) ? [] : found;
    });
    expect(problems).toStrictEqual([]);
  });

  it('[PCMD-06] a check of an output needs no write argument of its target, and a command with neither mode still names it', () => {
    const places: CommandPlaces = {
      ...PLACES,
      commands: [{ script: SCRIPT, args: ['--write', 'docs'] }],
    };
    const found = (text: string): readonly string[] => commandProblems(DOC, text, places);
    expect(found(`\`node ${SCRIPT} --check docs\``)).toStrictEqual([]);
    expect(found(`\`node ${SCRIPT} docs\``)).toStrictEqual([
      `${DOC}:1: the target of ${SCRIPT} also passes: --write`,
    ]);
    expect(found(`\`node ${SCRIPT} --check\``)).toStrictEqual([
      `${DOC}:1: the target of ${SCRIPT} also passes: docs`,
    ]);
  });
});
