import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isArray, isRecord, isString, propertyOf } from '@better-effect/kernel/guards';
import { outputOf } from '@better-effect/zf-harness-contract';
import type {
  HarnessHost,
  HarnessProfile,
  ProfilePrepareInput,
} from '@better-effect/zf-harness-contract';
import {
  extrasBlock,
  holdsBlock,
  joinedParts,
  linesOf,
  notIsolated,
  parseLine,
  step,
  valueOf,
  wholeMarkers,
  withoutExtras,
} from '@better-effect/zf-harness-contract/otel';
import type { SetupError } from '@better-effect/zf-harness-contract/otel';
import { grokBare } from './bare.ts';
import { GROK_BINARY } from './binary.ts';
import { GROK_BLOCK, ownTableHasOtel } from './otel/setup-grok.ts';
import { GROK_AUTH_VARIABLE, GROK_HOME_VARIABLE, grokAuthFileOf } from './home.ts';

export const GROK_PROFILE_NOTICE =
  'Grok starts in a profile home that the director owns. Nothing of your ~/.grok loads except the login, which the profile points at. Grok reads ~/.agents/skills and the plugins that ~/.claude/settings.json enables in every home, so the start of the director lists them once and turns each one off in the profile. One that you add later loads until the next start of the director. It still loads the permission rules of the ~/.claude settings files, and the skills and the config of the repo.';
const OWN_TABLE: Readonly<RegExp> = Object.freeze(/^\s*\[+\s*(?:skills|plugins)\s*[\].]/u);
const SAFE_TEXT: Readonly<RegExp> = Object.freeze(/^[^\p{Cc}"\\]+$/u);

export interface GrokExtras {
  readonly skillFolders: readonly string[];
  readonly plugins: readonly string[];
}
export interface GrokListed extends GrokExtras {
  readonly dropped: number;
}

type ProfileHost = Pick<HarnessHost, 'exec' | 'userHome' | 'env'>;

function rowsOf(report: Record<string, unknown>, key: string): readonly Record<string, unknown>[] {
  const rows = report[key];
  return isArray(rows) ? rows.filter(isRecord) : [];
}

function skillFolder(row: Record<string, unknown>, root: string): readonly string[] {
  const { source } = row;
  const file = isRecord(source) ? propertyOf(source, 'path', isString) : undefined;
  if (row['disabled'] === true || file === undefined) return [];
  return file.startsWith(`${root}/`) ? [path.dirname(file)] : [];
}

function pluginName(row: Record<string, unknown>): readonly string[] {
  const name = propertyOf(row, 'name', isString);
  const mine = row['scope'] === 'user' && row['enabled'] === true;
  return mine ? [name ?? ''] : [];
}

export function grokExtrasOf(stdout: string, userHome: string): GrokListed | undefined {
  const report = parseLine(stdout);
  if (!isRecord(report) || !isArray(report['skills']) || !isArray(report['plugins'])) {
    return undefined;
  }
  const root = path.join(userHome, '.agents', 'skills');
  const folders = rowsOf(report, 'skills').flatMap((row) => skillFolder(row, root));
  const names = rowsOf(report, 'plugins').flatMap(pluginName);
  const safe = (items: readonly string[]) => items.filter((item) => SAFE_TEXT.test(item));
  const kept = { folders: safe(folders), names: safe(names) };
  return {
    skillFolders: [...new Set([root, ...kept.folders])].toSorted(),
    plugins: [...new Set(kept.names)].toSorted(),
    dropped: folders.length + names.length - kept.folders.length - kept.names.length,
  };
}

function listText(items: readonly string[]): string {
  return `[${items.map((item) => `"${item}"`).join(', ')}]`;
}

export function grokConfigText(rest: string, extras: GrokExtras): string {
  const lines = [
    '[skills]',
    `ignore = ${listText(extras.skillFolders)}`,
    '[plugins]',
    `disabled = ${listText(extras.plugins)}`,
  ];
  return joinedParts([rest, extrasBlock(lines)]);
}

function listedExtras(host: ProfileHost): Op<GrokListed | undefined> {
  return op('grok-extras')(async (ctx) => {
    const shown = await ctx.use(outputOf(host.exec, GROK_BINARY, ['inspect', '--json']));
    return shown?.code === 0 ? grokExtrasOf(shown.stdout, host.userHome) : undefined;
  });
}

function prepare(
  host: ProfileHost,
  input: ProfilePrepareInput,
): Op<string | undefined, SetupError> {
  return op<{ errors: SetupError }>('grok-profile-prepare')(async (ctx) => {
    const { system, env } = input.setup;
    const file = path.join(env[GROK_HOME_VARIABLE] ?? '', 'config.toml');
    const before = await ctx.use(step(wholeMarkers(file, valueOf(system.readText(file)) ?? '')));
    const rest = withoutExtras(before);
    if (linesOf(rest).some((line) => OWN_TABLE.test(line))) {
      return 'config.toml of the profile has its own [skills] or [plugins] table';
    }
    const open = joinedParts([rest]);
    if (open !== before) await ctx.use(step(system.writeText(file, open)));
    const extras = await ctx.use(listedExtras(host));
    const after = await ctx.use(step(wholeMarkers(file, valueOf(system.readText(file)) ?? open)));
    const next = extras === undefined ? before : grokConfigText(withoutExtras(after), extras);
    if (next !== after) await ctx.use(step(system.writeText(file, next)));
    return extras === undefined
      ? 'grok inspect gave no list of skills and plugins'
      : notIsolated(extras.dropped);
  });
}

export function grokProfile(host: ProfileHost): HarnessProfile {
  return {
    variable: GROK_HOME_VARIABLE,
    pointer: {
      kind: 'variable',
      variable: GROK_AUTH_VARIABLE,
      file: path.resolve(grokAuthFileOf(host.env, host.userHome)),
    },
    bare: { ...grokBare, kept: GROK_PROFILE_NOTICE },
    login: [GROK_BINARY, 'login'],
    telemetryKept: (text) => holdsBlock(text, GROK_BLOCK) || ownTableHasOtel(text),
    prepare: (input) => prepare(host, input),
  };
}
