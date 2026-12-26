import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { execPath } from 'node:process';
import { airlock, airlockSync, causeOf, err, ok, op, panic, settle } from '@better-effect/kernel';
import type { Op, SyncResult } from '@better-effect/kernel';
import { errorMessage, isRecord, outcomeMessage } from '@better-effect/kernel/guards';
import {
  git,
  mapIoError,
  MISSING_CODE,
  readJsonFile,
  readText,
  removePath,
  writeFile,
} from '@better-effect/tools-io';
import { RuleFindingsError } from '../errors.ts';
import type { HostCommand, HostOutput, ProjectFile, Sources } from '../model.ts';

interface HostEnd {
  readonly status: number | null;
  readonly endedBy: NodeJS.Signals | null;
  readonly stdout: string;
  readonly stderr: string;
}

const MANIFEST = 'package.json';
const PROJECT_FILE = 'project.json';
const LIST_PROJECTS: readonly string[] = Object.freeze([
  'ls-files',
  '-z',
  '--cached',
  '--others',
  '--exclude-standard',
]);

function fileText(file: string): Op<string, RuleFindingsError> {
  return op<{ errors: RuleFindingsError }>('file-text')(async (ctx) => {
    const read = readText(file);
    if (read.kind === 'defect') return panic(read.defect);
    if (read.kind === 'ok') return Promise.resolve(read.value);
    const message = `cannot read ${file}: ${read.error.message}`;
    return ctx.fail(new RuleFindingsError({ message, cause: read.error }));
  });
}

function projectNames(root: string): SyncResult<readonly string[], RuleFindingsError> {
  const listed = mapIoError(
    git(root, LIST_PROJECTS),
    (error) =>
      new RuleFindingsError({
        message: `cannot list the files of ${root}: ${error.message}`,
        cause: error,
      }),
  );
  if (listed.kind !== 'ok') return listed;
  const names = listed.value.toString('utf8').split('\0');
  return ok(
    [...new Set(names)].filter((name) => path.posix.basename(name) === PROJECT_FILE).toSorted(),
  );
}

function projectTexts(root: string): SyncResult<readonly ProjectFile[], RuleFindingsError> {
  const names = projectNames(root);
  if (names.kind !== 'ok') return names;
  const files: ProjectFile[] = [];
  for (const name of names.value) {
    const read = readText(path.join(root, name));
    if (read.kind === 'defect') return read;
    if (read.kind === 'ok') {
      files.push({ path: name, text: read.value });
    } else if (read.error.code !== MISSING_CODE) {
      const message = `cannot read ${name}: ${read.error.message}`;
      return err(new RuleFindingsError({ message, cause: read.error }));
    }
  }
  return ok(files);
}

function projectFiles(root: string): Op<readonly ProjectFile[], RuleFindingsError> {
  return op<{ errors: RuleFindingsError }>('project-files')(async (ctx) => {
    const files = projectTexts(root);
    if (files.kind === 'failure') return ctx.fail(files.error);
    if (files.kind === 'defect') return panic(files.defect);
    return Promise.resolve(files.value);
  });
}

function binaryOf({ host, root }: HostCommand): SyncResult<string, RuleFindingsError> {
  const manifest = airlockSync(
    () => createRequire(path.join(root, MANIFEST)).resolve(`${host}/${MANIFEST}`),
    (thrown) =>
      new RuleFindingsError({
        message: `${host} is not installed in ${root}: ${errorMessage(thrown)}`,
        cause: thrown,
      }),
  );
  if (manifest.kind !== 'ok') return manifest;
  const read = mapIoError(
    readJsonFile(manifest.value),
    (error) =>
      new RuleFindingsError({
        message: `cannot read ${manifest.value}: ${error.message}`,
        cause: error,
      }),
  );
  if (read.kind !== 'ok') return read;
  const bin = isRecord(read.value) ? read.value['bin'] : undefined;
  const file = isRecord(bin) ? bin[host] : bin;
  return typeof file === 'string'
    ? ok(path.join(path.dirname(manifest.value), file))
    : err(new RuleFindingsError({ message: `${manifest.value} names no start file of ${host}` }));
}

function hostEnd(
  { host, root, configFile, paths }: HostCommand,
  binary: string,
): Op<HostEnd, RuleFindingsError> {
  const door = airlock({
    classify: (thrown) =>
      new RuleFindingsError({
        message: `${host} did not start over ${paths.join(' ')}: ${errorMessage(thrown)}`,
        cause: thrown,
      }),
    retryOnError: false,
  });
  return door(
    async (signal) =>
      new Promise<HostEnd>((resolve, reject) => {
        const targets = paths.map((entry) => (entry.startsWith('-') ? `./${entry}` : entry));
        const child = spawn(execPath, [binary, '-c', configFile, '-f', 'json', ...targets], {
          cwd: root,
          stdio: ['ignore', 'pipe', 'pipe'],
          signal,
        });
        child.on('error', (error) => {
          if (child.pid === undefined) reject(error);
        });
        const stdout: string[] = [];
        const stderr: string[] = [];
        child.stdout.setEncoding('utf8');
        child.stdout.on('data', (chunk: string) => stdout.push(chunk));
        child.stderr.setEncoding('utf8');
        child.stderr.on('data', (chunk: string) => stderr.push(chunk));
        child.on('close', (status, endedBy) => {
          resolve({ status, endedBy, stdout: stdout.join(''), stderr: stderr.join('') });
        });
      }),
  );
}

function hostOutput(command: HostCommand, binary: string): Op<HostOutput, RuleFindingsError> {
  return op<{ errors: RuleFindingsError }>('host-output')(async (ctx) => {
    const { status, endedBy, stdout, stderr } = await ctx.use(hostEnd(command, binary));
    if (status !== null) return { status, stdout, stderr };
    const message = `${command.host} ended by ${String(endedBy)} over ${command.paths.join(' ')}`;
    return ctx.fail(new RuleFindingsError({ message }));
  });
}

function writtenConfig(command: HostCommand): SyncResult<void, RuleFindingsError> {
  const { configFile, configText } = command;
  return mapIoError(
    writeFile(configFile, configText),
    (error) =>
      new RuleFindingsError({
        message: `cannot write ${configFile}: ${error.message}`,
        cause: error,
      }),
  );
}

function runHost(command: HostCommand): Op<HostOutput, RuleFindingsError> {
  return op<{ errors: RuleFindingsError }>('run-host')(async (ctx) => {
    const binary = binaryOf(command);
    if (binary.kind === 'failure') return ctx.fail(binary.error);
    if (binary.kind === 'defect') return panic(binary.defect);
    const written = writtenConfig(command);
    const ended =
      written.kind === 'ok' ? await ctx.use(settle(hostOutput(command, binary.value))) : written;
    const kept = outcomeMessage(removePath(command.configFile));
    if (ended.kind === 'defect' || ended.kind === 'aborted') return panic(causeOf(ended));
    if (kept === '') return ended.kind === 'ok' ? ended.value : ctx.fail(ended.error);
    const reasons = [outcomeMessage(ended), `cannot remove ${command.configFile}: ${kept}`];
    const message = reasons.filter((reason) => reason !== '').join('; ');
    return ctx.fail(new RuleFindingsError({ message }));
  });
}

export const SOURCES: Sources = Object.freeze({ readText: fileText, projectFiles, runHost });
