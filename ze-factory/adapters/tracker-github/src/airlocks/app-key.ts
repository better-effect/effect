import { createPrivateKey } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { closeSync, fstatSync, lstatSync, openSync, readFileSync, realpathSync } from 'node:fs';
import process from 'node:process';
import { err, ok, settleSync } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import type { TrackerError } from '@better-effect/zf-model';
import { loginLost } from '../login-lost.ts';

const OTHERS = 0o077;
const FILE = 'the private key file of the App';

export function isMissing(file: string): Result<boolean, TrackerError> {
  const seen = settleSync(() => lstatSync(file, { throwIfNoEntry: false }));
  return seen.kind === 'ok'
    ? ok(seen.value === undefined)
    : err(loginLost(`${FILE} cannot be read`));
}

export function realFile(file: string): Result<string, TrackerError> {
  const real = settleSync(() => realpathSync(file));
  return real.kind === 'ok' ? ok(real.value) : err(loginLost(`${FILE} does not exist`));
}

export function parsedKey(text: string): Result<KeyObject, TrackerError> {
  const made = settleSync(() => createPrivateKey(text));
  if (made.kind !== 'ok') return err(loginLost('the private key of the App is no PEM key'));
  return made.value.asymmetricKeyType === 'rsa'
    ? ok(made.value)
    : err(loginLost('the private key of the App is no RSA key'));
}

function checkedText(open: number): Result<string, TrackerError> {
  const facts = fstatSync(open);
  if (!facts.isFile()) return err(loginLost(`${FILE} is no file`));
  if (facts.uid !== (process.getuid?.() ?? facts.uid)) {
    return err(loginLost(`${FILE} belongs to another user`));
  }
  return (facts.mode & OTHERS) === 0
    ? ok(readFileSync(open, 'utf8'))
    : err(loginLost(`${FILE} is open to the group or to other users. Fix: chmod 600 <the file>`));
}

export function privateText(file: string): Result<string, TrackerError> {
  const read = settleSync(() => {
    const open = openSync(file, 'r');
    try {
      return checkedText(open);
    } finally {
      closeSync(open);
    }
  });
  return read.kind === 'ok' ? read.value : err(loginLost(`${FILE} cannot be read`));
}
