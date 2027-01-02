import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { airlockSync, ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { PRIVATE_FILE } from '@better-effect/zf-harness-contract/otel';
import type { SetupError } from '@better-effect/zf-harness-contract/otel';
import { setupErrorOf } from '../errors.ts';
import { linkStays, loginLinkOf, lookOf } from '../login-link.ts';
import type { LinkFacts, LinkLook, LoginLink, ProfileHome } from '../login-link.ts';

type Answer<A> = SyncResult<A, SetupError>;
export type FolderState = 'missing' | 'ready' | 'link' | 'no-folder' | 'other-owner' | 'open-mode';

const PRIVATE_FOLDER = 0o700;
const MODE_BITS = 0o777;
const NO_THROW = Object.freeze({ throwIfNoEntry: false });

export function folderState(folder: string): Answer<FolderState> {
  return airlockSync(() => {
    const found = lstatSync(folder, NO_THROW);
    if (found === undefined) return 'missing';
    if (found.isSymbolicLink()) return 'link';
    if (!found.isDirectory()) return 'no-folder';
    if (process.getuid !== undefined && found.uid !== process.getuid()) return 'other-owner';
    return (found.mode & MODE_BITS) === PRIVATE_FOLDER ? 'ready' : 'open-mode';
  }, setupErrorOf);
}

export function makePrivateFolder(folder: string): Answer<void> {
  return airlockSync(() => {
    mkdirSync(folder, { recursive: true, mode: PRIVATE_FOLDER });
  }, setupErrorOf);
}

function linkFacts({ link, goal, record }: LoginLink): Answer<LinkFacts> {
  return airlockSync(() => {
    const found = lstatSync(link, NO_THROW);
    const login = statSync(goal, NO_THROW) !== undefined;
    if (found?.isSymbolicLink() !== true) {
      const kind = found === undefined ? 'none' : 'file';
      return { kind, target: link, made: false, self: false, login };
    }
    const target = readlinkSync(link);
    const known = statSync(record, NO_THROW)?.isFile() === true;
    const own = statSync(path.dirname(link));
    const asked = statSync(path.dirname(goal), NO_THROW);
    const sameFolder = own.ino === asked?.ino && own.dev === asked.dev;
    return {
      kind: 'link',
      target,
      made: known && readFileSync(record, 'utf8') === target,
      self: sameFolder && path.basename(link) === path.basename(goal),
      login,
    };
  }, setupErrorOf);
}

export function linkLook(login: LoginLink): Answer<LinkLook> {
  const facts = linkFacts(login);
  return facts.kind === 'ok' ? ok(lookOf(facts.value, login)) : facts;
}

export function loginMoves(home: ProfileHome): Answer<boolean> {
  const login = loginLinkOf(home);
  if (login === undefined) return ok(false);
  const look = linkLook(login);
  return look.kind === 'ok' ? ok(look.value === 'none' || look.value === 'stale') : look;
}

export function pointLink(login: LoginLink): Answer<LinkLook> {
  const facts = linkFacts(login);
  if (facts.kind !== 'ok') return facts;
  const look = lookOf(facts.value, login);
  if (linkStays(look, facts.value)) return ok(look);
  return airlockSync(() => {
    const { link, goal, record } = login;
    if (look !== 'none') unlinkSync(link);
    rmSync(record, { force: true });
    if (!facts.value.login) return 'none';
    mkdirSync(path.dirname(record), { recursive: true, mode: PRIVATE_FOLDER });
    writeFileSync(record, goal, { mode: PRIVATE_FILE });
    symlinkSync(goal, link);
    return 'current';
  }, setupErrorOf);
}
