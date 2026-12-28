import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import {
  appendFileSync,
  closeSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  watch,
  writeFileSync,
} from 'node:fs';
import type { Dirent, FSWatcher } from 'node:fs';
import type { JobFiles } from '../detached-job.ts';

const SHELL = '/bin/sh';
const PRIVATE_FOLDER = 0o700;
const PRIVATE_FILE = 0o600;

export interface JobStart {
  readonly files: JobFiles;
  readonly command: readonly string[];
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  readonly merged: boolean;
}

export const DETACHED_IO = Object.freeze({
  read: (file: string): string => readFileSync(file, 'utf8'),
  size: (file: string): number => statSync(file).size,
  entries: (folder: string): readonly Dirent[] => readdirSync(folder, { withFileTypes: true }),
  probe: (pid: number): boolean => process.kill(pid, 0),
  watch: (folder: string, onChange: (name: string | null) => void): FSWatcher =>
    watch(folder, { persistent: false }, (_event, name) => {
      onChange(name);
    }).on('error', () => undefined),
  write: (file: string, text: string): void => {
    const temp = `${file}.tmp`;
    writeFileSync(temp, text, { mode: PRIVATE_FILE });
    renameSync(temp, file);
  },
  remove: (file: string): void => {
    rmSync(file, { force: true });
  },
  append: (from: string, to: string): void => {
    appendFileSync(to, readFileSync(from));
  },
  makeFolder: (folder: string): void => {
    mkdirSync(folder, { recursive: true, mode: PRIVATE_FOLDER });
  },
  spawn: (input: JobStart, wrapper: string): ChildProcess => {
    const { files, command, cwd, env, merged } = input;
    const log = openSync(files.log, 'a', PRIVATE_FILE);
    try {
      const errors = openSync(merged ? files.log : files.errors, 'a', PRIVATE_FILE);
      try {
        return spawn(SHELL, ['-c', wrapper, 'heavy-job', files.job, files.exit, ...command], {
          cwd,
          env,
          stdio: ['ignore', log, errors],
          detached: true,
        });
      } finally {
        closeSync(errors);
      }
    } finally {
      closeSync(log);
    }
  },
});
