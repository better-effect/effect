import { isString, propertyOf } from '@better-effect/kernel/guards';
import { DEFAULT_GITHUB_MCP, DEFAULT_MODEL } from '../config.ts';
import { done, failed } from './types.ts';
import type { Outcome } from './types.ts';

export interface LocalConfig {
  readonly endpoint: string;
  readonly roomId: string;
  readonly timelineId: string | undefined;
  readonly ownerId: string;
  readonly ownerLogin: string;
  readonly repository: string;
  readonly model: string;
  readonly githubMcp: string;
}

const REQUIRED = Object.freeze(['endpoint', 'roomId', 'ownerId', 'ownerLogin', 'repository']);
const REPOSITORY: Readonly<RegExp> = Object.freeze(/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/u);
const MODEL: Readonly<RegExp> = Object.freeze(/^claude-[a-z0-9-]+$/u);

function secure(url: string): boolean {
  return URL.canParse(url) && new URL(url).protocol === 'https:';
}

export function localConfigOf(value: unknown): Outcome<LocalConfig> {
  const read = (key: string): string => (propertyOf(value, key, isString) ?? '').trim();
  const missing = REQUIRED.filter((key) => read(key) === '');
  if (missing.length > 0) return failed(`the config names no ${missing.join(', ')}`);
  const model = read('model') === '' ? DEFAULT_MODEL : read('model');
  const github = read('githubMcp') === '' ? DEFAULT_GITHUB_MCP : read('githubMcp');
  if (!secure(read('endpoint'))) return failed('the endpoint is not an https address');
  if (!secure(github)) return failed('the GitHub MCP address is not an https address');
  if (!REPOSITORY.test(read('repository'))) return failed('the repository is not owner/name');
  if (!MODEL.test(model)) return failed('the model is not a Claude model id');
  return done({
    endpoint: read('endpoint'),
    roomId: read('roomId'),
    timelineId: read('timelineId') === '' ? undefined : read('timelineId'),
    ownerId: read('ownerId'),
    ownerLogin: read('ownerLogin'),
    repository: read('repository'),
    model,
    githubMcp: github,
  });
}

export function isOwner(login: string, config: Pick<LocalConfig, 'ownerLogin'>): boolean {
  return login.trim() !== '' && login.trim() === config.ownerLogin;
}
