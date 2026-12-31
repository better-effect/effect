import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  realpathSync,
} from 'node:fs';
import type { Stats } from 'node:fs';
import path from 'node:path';
import { panic, settleSync } from '@better-effect/kernel';
import { errorCode } from '@better-effect/kernel/guards';
import type { SafeRead, SafeRefusal } from '@better-effect/zf-ports';

const MISSING = 'ENOENT';
const NOT_A_FOLDER = 'ENOTDIR';
const LOOP = 'ELOOP';
const OPEN_FLAGS = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
const MISSING_FILE: SafeRead = Object.freeze({ kind: 'missing' });

function refused(why: SafeRefusal): SafeRead {
  return { kind: 'refused', why };
}

function partsOf(name: string): readonly string[] | undefined {
  if (path.isAbsolute(name)) return undefined;
  const parts = name.split(/[\\/]+/u).filter((part) => part !== '' && part !== '.');
  return parts.length === 0 || parts.includes('..') ? undefined : parts;
}

function judged(stat: Stats, last: boolean): SafeRead | undefined {
  if (stat.isSymbolicLink()) return refused('link');
  const fine = last ? stat.isFile() : stat.isDirectory();
  return fine ? undefined : refused('not-regular');
}

function probeParts(dir: string, parts: readonly string[]): SafeRead | undefined {
  let current = dir;
  for (const [index, part] of parts.entries()) {
    current = path.join(current, part);
    const stat = settleSync(() => lstatSync(current));
    if (stat.kind !== 'ok') {
      const code = errorCode(stat.defect);
      if (code === MISSING) return MISSING_FILE;
      return code === NOT_A_FOLDER ? refused('not-regular') : panic(stat.defect);
    }
    const verdict = judged(stat.value, index === parts.length - 1);
    if (verdict !== undefined) return verdict;
  }
  return undefined;
}

function readHandle(fd: number, maxBytes: number): SafeRead {
  const stat = fstatSync(fd);
  if (!stat.isFile()) return refused('not-regular');
  if (stat.nlink > 1) return refused('link');
  if (stat.size > maxBytes) return refused('too-large');
  const buffer = Buffer.alloc(Math.min(stat.size, maxBytes) + 1);
  let total = 0;
  while (total < buffer.length) {
    const got = readSync(fd, buffer, total, buffer.length - total, null);
    if (got === 0) break;
    total += got;
  }
  if (total > maxBytes) return refused('too-large');
  return { kind: 'text', text: buffer.subarray(0, total).toString('utf8'), size: total };
}

function readFile(file: string, maxBytes: number): SafeRead {
  const opened = settleSync(() => openSync(file, OPEN_FLAGS));
  if (opened.kind !== 'ok') {
    const code = errorCode(opened.defect);
    if (code === MISSING) return MISSING_FILE;
    return code === LOOP ? refused('link') : panic(opened.defect);
  }
  const read = settleSync(() => readHandle(opened.value, maxBytes));
  closeSync(opened.value);
  return read.kind === 'ok' ? read.value : panic(read.defect);
}

function folderOf(dir: string): { readonly real: string } | SafeRead {
  const stat = settleSync(() => lstatSync(dir));
  if (stat.kind !== 'ok') {
    const code = errorCode(stat.defect);
    if (code === MISSING) return MISSING_FILE;
    return code === NOT_A_FOLDER ? refused('not-regular') : panic(stat.defect);
  }
  if (stat.value.isSymbolicLink()) return refused('link');
  if (!stat.value.isDirectory()) return refused('not-regular');
  const real = settleSync(() => realpathSync(dir));
  if (real.kind === 'ok') return { real: real.value };
  return errorCode(real.defect) === MISSING ? MISSING_FILE : panic(real.defect);
}

export function safeReadOf(dir: string, name: string, maxBytes: number): SafeRead {
  const parts = partsOf(name);
  if (parts === undefined) return refused('outside');
  const folder = folderOf(dir);
  if ('kind' in folder) return folder;
  return probeParts(folder.real, parts) ?? readFile(path.join(folder.real, ...parts), maxBytes);
}
