import {
  appendFileSync,
  linkSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { airlock, panic, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { errorCode } from '@better-effect/kernel/guards';
import type { StateError } from '../errors.ts';
import { stateErrorOf } from '../state-error.ts';

const MISSING = 'ENOENT';
const TAKEN = 'EEXIST';
const PRIVATE_FILE = 0o600;
const PRIVATE_WRITE = Object.freeze({ mode: PRIVATE_FILE });

export function readTextFile(file: string): Op<string | undefined, StateError> {
  return airlock<StateError>({
    classify: (thrown) => stateErrorOf(file, thrown),
    retryOnError: false,
  })(() => {
    const read = settleSync(() => readFileSync(file, 'utf8'));
    if (read.kind === 'ok') return read.value;
    return errorCode(read.defect) === MISSING ? undefined : panic(read.defect);
  });
}

export function writeAtomicFile(file: string, text: string, pid: number): Op<void, StateError> {
  const temp = `${file}.tmp-${String(pid)}`;
  return airlock<StateError>({
    classify: (thrown) => stateErrorOf(file, thrown),
    retryOnError: false,
  })(() => {
    writeFileSync(temp, text, { mode: PRIVATE_FILE });
    renameSync(temp, file);
  });
}

export function appendTextFile(file: string, text: string): Op<void, StateError> {
  return airlock<StateError>({
    classify: (thrown) => stateErrorOf(file, thrown),
    retryOnError: false,
  })(() => {
    appendFileSync(file, text);
  });
}

export function makeFolder(folder: string, mode: number): Op<void, StateError> {
  return airlock<StateError>({
    classify: (thrown) => stateErrorOf(folder, thrown),
    retryOnError: false,
  })(() => {
    mkdirSync(folder, { recursive: true, mode });
  });
}

export function removePathOf(target: string, recursive: boolean): Op<void, StateError> {
  return airlock<StateError>({
    classify: (thrown) => stateErrorOf(target, thrown),
    retryOnError: false,
  })(() => {
    rmSync(target, { recursive, force: true });
  });
}

export function pathIsThere(target: string): Op<boolean, StateError> {
  return airlock<StateError>({
    classify: (thrown) => stateErrorOf(target, thrown),
    retryOnError: false,
  })(() => settleSync(() => statSync(target)).kind === 'ok');
}

export function createWithText(file: string, text: string, pid: number): Op<boolean, StateError> {
  const temp = `${file}.tmp-${String(pid)}`;
  const classify = (thrown: unknown): StateError => stateErrorOf(file, thrown);
  return airlock<StateError>({ classify, retryOnError: false })(() => {
    writeFileSync(temp, text, PRIVATE_WRITE);
    const made = settleSync(() => {
      linkSync(temp, file);
    });
    rmSync(temp, { force: true });
    if (made.kind === 'ok') return true;
    return errorCode(made.defect) === TAKEN ? false : panic(made.defect);
  });
}
