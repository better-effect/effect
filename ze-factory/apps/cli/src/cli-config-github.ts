import { isRecord, isString } from '@better-effect/kernel/guards';
import type { ActsFor, GithubAppConfig, GithubConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';

const KEY = 'github';
const APP = `${KEY}.app`;
const ACTS_FOR = `${KEY}.actsFor`;
const HOST: Readonly<RegExp> = Object.freeze(/^github\.com$/u);
const USER: Readonly<RegExp> = Object.freeze(/^[a-z\d](?:[a-z\d_]|-(?=[a-z\d])){0,38}$/iu);
const BOT: Readonly<RegExp> = Object.freeze(/^[a-z\d][a-z\d-]{0,60}\[bot\]$/u);
const VARIABLE: Readonly<RegExp> = Object.freeze(/^[A-Z][A-Z0-9_]{0,99}$/u);
const CLIENT: Readonly<RegExp> = Object.freeze(/^(?:gh|http)$/u);
const ITEM_READS: Readonly<RegExp> = Object.freeze(/^(?:rest|graphql)$/u);
const QUESTION_SCAN: Readonly<RegExp> = Object.freeze(/^(?:updated|created)$/u);
const KEY_FILE: Readonly<RegExp> = Object.freeze(/^(?:~\/|\/)[^\r\n]{1,1000}$/u);
type Texts = Readonly<Record<string, string>>;

function textIn(
  section: Readonly<Record<string, unknown>>,
  name: string,
  problems: string[],
): (key: string, shape: Readonly<RegExp>) => Texts {
  return (key, shape) => {
    const value = section[key];
    if (value === undefined) return {};
    if (typeof value === 'string' && shape.test(value)) return { [key]: value };
    problems.push(`${name}.${key}`);
    return {};
  };
}

function idIn(
  section: Readonly<Record<string, unknown>>,
  key: 'appId' | 'installationId',
  problems: string[],
): number {
  const value = section[key];
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return value;
  problems.push(`${APP}.${key}`);
  return 0;
}

function appIn(
  github: Readonly<Record<string, unknown>>,
  problems: string[],
): { readonly app?: GithubAppConfig } {
  const section = github['app'];
  if (section === undefined) return {};
  if (!isRecord(section)) {
    problems.push(APP);
    return {};
  }
  const text = textIn(section, APP, problems);
  const app: GithubAppConfig = {
    appId: idIn(section, 'appId', problems),
    installationId: idIn(section, 'installationId', problems),
    ...text('privateKeyFile', KEY_FILE),
    ...text('privateKeyEnv', VARIABLE),
  };
  const both = section['privateKeyFile'] !== undefined && section['privateKeyEnv'] !== undefined;
  const none = section['privateKeyFile'] === undefined && section['privateKeyEnv'] === undefined;
  if (both || none) problems.push(`${APP}.privateKeyFile`);
  return { app };
}

function actsForIn(
  github: Readonly<Record<string, unknown>>,
  problems: string[],
): { readonly actsFor?: ActsFor } {
  const section = github['actsFor'];
  if (section === undefined) return {};
  if (!isRecord(section)) {
    problems.push(ACTS_FOR);
    return {};
  }
  const pairs = Object.entries(section);
  const unknown = pairs.filter(([bot]) => !BOT.test(bot));
  const known = pairs.filter(([bot]) => BOT.test(bot));
  const fine = known.every(([, login]) => isString(login) && USER.test(login));
  const wrong = [
    ...unknown.map(([bot]) => `${ACTS_FOR}.${bot} (an unknown key)`),
    ...(fine ? [] : [ACTS_FOR]),
  ];
  for (const problem of wrong) problems.push(problem);
  if (wrong.length > 0) return {};
  return { actsFor: Object.fromEntries(pairs.map(([bot, login]) => [bot, String(login)])) };
}

export function githubIn(root: unknown, problems: string[]): { readonly github?: GithubConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  const text = textIn(section, KEY, problems);
  const github: GithubConfig = {
    ...text('host', HOST),
    ...text('user', USER),
    ...text('tokenEnv', VARIABLE),
    ...text('client', CLIENT),
    ...text('writes', CLIENT),
    ...text('itemReads', ITEM_READS),
    ...text('questionScan', QUESTION_SCAN),
    ...appIn(section, problems),
    ...actsForIn(section, problems),
  };
  if (github.tokenEnv !== undefined && (github.user ?? github.host) !== undefined) {
    problems.push(`${KEY}.tokenEnv`);
  }
  const named = section['actsFor'] === undefined ? {} : github.actsFor;
  if (github.app !== undefined && named !== undefined && Object.keys(named).length === 0) {
    problems.push(ACTS_FOR);
  }
  return { github };
}
