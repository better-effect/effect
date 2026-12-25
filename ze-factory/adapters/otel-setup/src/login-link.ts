import path from 'node:path';
import type { HarnessProfile } from '@better-effect/zf-harness-contract';

export const DIRECTOR_PART = '.agent-director';
export const LOGIN_RECORD = 'login-link';

export type LinkLook = 'none' | 'own-login' | 'self' | 'current' | 'stale' | 'foreign';
export interface ProfileHome {
  readonly folder: string;
  readonly profile: HarnessProfile;
}
export interface LoginLink {
  readonly link: string;
  readonly goal: string;
  readonly record: string;
}
export interface LinkFacts {
  readonly kind: 'none' | 'file' | 'link';
  readonly target: string;
  readonly made: boolean;
  readonly self: boolean;
  readonly login: boolean;
}

export function loginLinkOf({ folder, profile }: ProfileHome): LoginLink | undefined {
  const { pointer } = profile;
  if (pointer.kind !== 'link') return undefined;
  return {
    link: path.join(folder, pointer.name),
    goal: path.resolve(pointer.file),
    record: path.join(folder, DIRECTOR_PART, LOGIN_RECORD),
  };
}

export function lookOf(facts: LinkFacts, { link, goal }: LoginLink): LinkLook {
  if (facts.kind === 'none') return 'none';
  if (facts.kind === 'file') return 'own-login';
  if (facts.self) return 'self';
  if (path.resolve(path.dirname(link), facts.target) === goal) return 'current';
  return facts.made ? 'stale' : 'foreign';
}

export function linkStays(look: LinkLook, facts: LinkFacts): boolean {
  return look === 'current' ? facts.login || !facts.made : look !== 'none' && look !== 'stale';
}

export function linkProblem(look: LinkLook, { link, goal }: LoginLink): string | undefined {
  if (look === 'self') {
    return `the login ${goal} is the one of the profile itself: start without the variable that names this home`;
  }
  return look === 'foreign'
    ? `the login link ${link} does not point at ${goal}, and the director did not make it: remove that link, or start with the home that it points at`
    : undefined;
}
