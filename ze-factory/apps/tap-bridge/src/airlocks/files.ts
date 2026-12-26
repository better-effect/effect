import {
  closeSync,
  existsSync,
  fstatSync,
  openSync,
  readSync,
  renameSync,
  watch,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { airlock, panic, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { errorCode, errorMessage } from '@better-effect/kernel/guards';
import { BridgeError } from '../model/error.ts';

export interface Lines {
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

export interface Bell {
  readonly rest: (sleeping: Promise<void>) => Promise<void>;
  readonly close: () => void;
}

const MISSING = 'ENOENT';
const NEWLINE = 10;
const PRIVATE_FILE = 0o600;
const SPOOL_END = '.json';
const NO_LINES: Lines = Object.freeze({ text: '', start: 0, end: 0 });
const BORDER = Object.freeze({
  classify: (thrown: unknown): BridgeError => new BridgeError({ message: errorMessage(thrown) }),
  retryOnError: false,
} as const);

export function linesFrom(file: string, from: number): Op<Lines, BridgeError> {
  return airlock(BORDER)(() => {
    const opened = settleSync(() => openSync(file, 'r'));
    if (opened.kind !== 'ok') {
      return errorCode(opened.defect) === MISSING ? NO_LINES : panic(opened.defect);
    }
    try {
      const { size } = fstatSync(opened.value);
      const start = from > size ? 0 : from;
      const bytes = Buffer.alloc(size - start);
      const count = readSync(opened.value, bytes, 0, bytes.length, start);
      const whole = bytes.subarray(0, count).lastIndexOf(NEWLINE) + 1;
      return { text: bytes.toString('utf8', 0, whole), start, end: start + whole };
    } finally {
      closeSync(opened.value);
    }
  });
}

export function writeSpoolFile(file: string, text: string): Op<void, BridgeError> {
  return airlock(BORDER)(() => {
    writeFileSync(`${file}.tmp`, text, { mode: PRIVATE_FILE });
    renameSync(`${file}.tmp`, file);
  });
}

export function folderBell(folder: string): Op<Bell, BridgeError> {
  return airlock(BORDER)(() => {
    let rung = false;
    let wake: (() => void) | undefined;
    const watcher = watch(folder, { persistent: false }, (_event, name) => {
      if (name?.endsWith(SPOOL_END) !== true || !existsSync(path.join(folder, name))) return;
      rung = true;
      wake?.();
    });
    const close = (): void => {
      watcher.close();
    };
    watcher.on('error', close);
    return {
      rest: async (sleeping) => {
        if (!rung) {
          const ringing = new Promise<void>((resolve) => {
            wake = resolve;
          });
          await Promise.race([sleeping, ringing]);
        }
        rung = false;
      },
      close,
    };
  });
}
