import path from 'node:path';
import type { HarnessID } from './model.ts';

export interface ProfilesConfig {
  readonly harnesses: readonly HarnessID[];
}

export const DEFAULT_PROFILES: ProfilesConfig = Object.freeze({ harnesses: Object.freeze([]) });
export const PROFILES_FOLDER = 'profiles';

export function profileFolderOf(directorHome: string, harness: HarnessID): string {
  return path.join(directorHome, PROFILES_FOLDER, harness);
}
