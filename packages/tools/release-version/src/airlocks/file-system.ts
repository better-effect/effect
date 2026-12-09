import { airlockSync } from '@better-effect/kernel';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import type { Dirent } from 'node:fs';
import { toError } from '../errors.ts';
import type { Step } from '../errors.ts';

export function pathExists(full: string): boolean {
  return existsSync(full);
}

export function readFileText(full: string): Step<string> {
  return airlockSync(() => readFileSync(full, 'utf8'), toError);
}

export function readFileBytes(full: string): Step<Buffer> {
  return airlockSync(() => readFileSync(full), toError);
}

export function readFileBytesIfPresent(full: string): Step<Buffer | undefined> {
  return airlockSync(() => (existsSync(full) ? readFileSync(full) : undefined), toError);
}

export function writeFileBytes(full: string, content: string | Buffer): Step<void> {
  return airlockSync(() => {
    writeFileSync(full, content);
  }, toError);
}

export function removePath(full: string, recursive: boolean): Step<void> {
  return airlockSync(() => {
    rmSync(full, { recursive, force: true });
  }, toError);
}

export function makeDirectory(full: string): Step<void> {
  return airlockSync(() => {
    mkdirSync(full, { recursive: true });
  }, toError);
}

export function listDirectory(full: string): Step<readonly Dirent[]> {
  return airlockSync(() => readdirSync(full, { withFileTypes: true }), toError);
}

export function listNames(full: string): Step<readonly string[]> {
  return airlockSync(() => readdirSync(full), toError);
}

export function realPath(full: string): Step<string> {
  return airlockSync(() => realpathSync(full), toError);
}
