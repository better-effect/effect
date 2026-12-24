import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { HarnessID, LoginKind } from '@better-effect/zf-model';
import type { HarnessBare, HarnessFactory, HarnessProfile } from './contract.ts';

export const PROFILE_LOGIN_COMMAND = 'pnpm contribute --login';

export interface ProfilePart {
  readonly profile?: HarnessProfile;
  readonly profileHome?: string;
}

export function profileLoginFix(id: HarnessID): string {
  return `${PROFILE_LOGIN_COMMAND} ${id}`;
}

export function loginFixOf(
  part: ProfilePart,
  seed: { readonly id: HarnessID; readonly loginFix: string },
): string {
  return part.profileHome === undefined ? seed.loginFix : profileLoginFix(seed.id);
}

export function profilePart(seed: {
  readonly profile?: HarnessProfile;
  readonly profileHome?: string | undefined;
}): ProfilePart {
  const { profile, profileHome } = seed;
  if (profile === undefined) return {};
  return profileHome === undefined ? { profile } : { profile, profileHome };
}

export function profileEnvOf(
  profile: Pick<HarnessProfile, 'variable' | 'pointer'>,
  profileHome: string,
): Readonly<Record<string, string>> {
  const { variable, pointer } = profile;
  return {
    [variable]: profileHome,
    ...(pointer.kind === 'variable' ? { [pointer.variable]: pointer.file } : {}),
  };
}

export function startBareOf(part: ProfilePart, bare: HarnessBare): HarnessBare {
  const { profile, profileHome } = part;
  return profile === undefined || profileHome === undefined
    ? bare
    : { ...profile.bare, env: { ...profile.bare.env, ...profileEnvOf(profile, profileHome) } };
}

export function beforeProfile(
  factory: HarnessFactory,
  profileHome: string,
  loginThere: (file: string) => boolean,
): HarnessFactory {
  return (host) => {
    const outside = factory(host);
    const inside = inProfile(factory, profileHome)(host);
    const file = outside.session.profile?.pointer.file;
    const loginKind = (): Op<LoginKind> =>
      file !== undefined && loginThere(file)
        ? outside.auth.loginKind()
        : op('profile-no-login')(async () => Promise.resolve('none'));
    return {
      ...inside,
      install: outside.install,
      models: outside.models,
      auth: { ...inside.auth, loginKind },
    };
  };
}

export function inProfile(factory: HarnessFactory, profileHome: string): HarnessFactory {
  return (host) => {
    const outside = factory(host);
    const { profile } = outside.session;
    if (profile === undefined) return outside;
    const moved = profileEnvOf(profile, profileHome);
    const inside = factory({
      ...host,
      profileHome,
      env: { ...host.env, ...moved },
      exec: (input) => host.exec({ ...input, env: { ...input.env, ...moved } }),
    });
    const kept = { ...(inside.session.profile ?? profile), pointer: profile.pointer };
    return { ...inside, session: { ...inside.session, profile: kept } };
  };
}
