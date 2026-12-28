import { sign } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import type { TrackerError } from '@better-effect/zf-model';
import { parsedKey, privateText, realFile } from './airlocks/app-key.ts';
import { loginLost } from './login-lost.ts';

const HOME_START = '~/';

export interface KeyFileInput {
  readonly file: string;
  readonly home: string;
  readonly repositories: readonly string[];
}

export function keyPathOf(
  { file, home }: Pick<KeyFileInput, 'file' | 'home'>,
  paths: Pick<typeof path, 'join' | 'resolve'> = path,
): string {
  return file.startsWith(HOME_START)
    ? paths.join(home, file.slice(HOME_START.length))
    : paths.resolve(file);
}

function isInside(folder: string, file: string): boolean {
  const relative = path.relative(folder, file);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function realOr(file: string): string {
  const real = realFile(file);
  return real.kind === 'ok' ? real.value : path.resolve(file);
}

function refusalOf(
  result: Exclude<Result<never, TrackerError>, { readonly kind: 'ok' }>,
): TrackerError {
  return result.kind === 'failure' ? result.error : loginLost('the key of the App cannot be read');
}

export function keyOfText(text: string): Op<KeyObject, TrackerError> {
  return op<{ errors: TrackerError }>('github-app-key-text')(async (ctx) => {
    const key = parsedKey(text.replaceAll(String.raw`\n`, '\n'));
    return Promise.resolve(key.kind === 'ok' ? key.value : ctx.fail(refusalOf(key)));
  });
}

export function keyOfFile(input: KeyFileInput): Op<KeyObject, TrackerError> {
  return op<{ errors: TrackerError }>('github-app-key-file')(async (ctx) => {
    const { repositories } = input;
    const full = keyPathOf(input);
    const real = realFile(full);
    if (real.kind !== 'ok') return ctx.fail(refusalOf(real));
    const named = path.join(realOr(path.dirname(full)), path.basename(full));
    const inside = repositories.some((folder) => {
      const root = realOr(folder);
      return isInside(root, real.value) || isInside(root, named);
    });
    if (inside) {
      return ctx.fail(
        loginLost('the private key file of the App is inside the repository. Move it out'),
      );
    }
    const text = privateText(real.value);
    return text.kind === 'ok' ? ctx.use(keyOfText(text.value)) : ctx.fail(refusalOf(text));
  });
}

function part(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

export function signedToken(key: KeyObject, claims: Readonly<Record<string, number>>): string {
  const head = `${part({ alg: 'RS256', typ: 'JWT' })}.${part(claims)}`;
  return `${head}.${sign('RSA-SHA256', Buffer.from(head), key).toString('base64url')}`;
}
