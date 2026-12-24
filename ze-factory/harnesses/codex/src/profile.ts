import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type {
  HarnessHost,
  HarnessProfile,
  ProfilePrepareInput,
} from '@better-effect/zf-harness-contract';
import {
  definitionsOf,
  extrasBlock,
  extrasOf,
  harnessHomeOf,
  holdsBlock,
  isUnder,
  joinedParts,
  notIsolated,
  step,
  readMarked,
  tomlText,
  withoutExtras,
} from '@better-effect/zf-harness-contract/otel';
import type { SetupError } from '@better-effect/zf-harness-contract/otel';
import { codexPromptWords, codexSkillsRead } from './bare-discovery.ts';
import { codexBareWords } from './bare.ts';
import { CODEX_BINARY } from './binary.ts';
import { CODEX_BLOCK, withoutOtel } from './otel/setup-codex.ts';

export const CODEX_HOME_VARIABLE = 'CODEX_HOME';
export const CODEX_AUTH_FILE = 'auth.json';
export const CODEX_PROFILE_NOTICE =
  'Codex starts in a profile home that the director owns. Nothing of your ~/.codex loads except the login, which the profile points at: no skill, plugin, hook, MCP server, memory, AGENTS.md or notify command. Codex reads ~/.agents/skills in every home, so the start of the director lists those skills once and turns each one off in the profile. A skill that you add there later loads until the next start of the director. It still loads the skills and the .codex config of the repo.';

const OWN_SKILLS =
  'config.toml of the profile has its own skills.config that is no [[skills.config]] list';
const OWN_ENTRY: ReadonlySet<string> = new Set(['skills.config.path', 'skills.config.enabled']);

type ProfileHost = Pick<HarnessHost, 'exec' | 'userHome' | 'env'>;

function ownTable(table: readonly string[]): boolean {
  return definitionsOf(table.join('\n')).every((found) =>
    found.kind === 'list' ? found.path === 'skills.config' : OWN_ENTRY.has(found.path),
  );
}

function hasSkillsConflict(text: string): boolean {
  return definitionsOf(withoutExtras(text, ownTable)).some(({ kind, scope, path: name }) => {
    if (kind === 'list') return name === 'skills';
    if (kind === 'table') return name === 'skills.config';
    return (
      !isUnder(scope, 'skills.config') && (name === 'skills' || isUnder(name, 'skills.config'))
    );
  });
}

function configText(current: string, extras: string): string {
  return joinedParts([withoutExtras(withoutOtel(current), ownTable), extras, CODEX_BLOCK]);
}

export function profileConfigText(current: string, files: readonly string[]): string {
  const tables = files.map(
    (file) => `[[skills.config]]\npath = ${tomlText(file)}\nenabled = false`,
  );
  return configText(current, extrasBlock(tables));
}

function prepare(
  host: ProfileHost,
  input: ProfilePrepareInput,
): Op<string | undefined, SetupError> {
  return op<{ errors: SetupError }>('codex-profile-prepare')(async (ctx) => {
    const { system, env } = input.setup;
    const file = path.join(env[CODEX_HOME_VARIABLE] ?? '', 'config.toml');
    const before = await ctx.use(step(readMarked(system, file)));
    if (hasSkillsConflict(before)) return OWN_SKILLS;
    const open = profileConfigText(before, []);
    if (open !== before) await ctx.use(step(system.writeText(file, open)));
    const words = codexPromptWords(codexBareWords(), []);
    const read = await ctx.use(codexSkillsRead(host, words, input.cwd, Number.POSITIVE_INFINITY));
    const after = await ctx.use(step(readMarked(system, file)));
    if (hasSkillsConflict(after)) return OWN_SKILLS;
    const next = read.ok
      ? profileConfigText(after, read.skills.items)
      : configText(after, extrasOf(before, ownTable));
    if (next !== after) await ctx.use(step(system.writeText(file, next)));
    if (!read.ok) return `the skills of ~/.agents/skills are not listed: ${read.why}`;
    return notIsolated(read.skills.dropped);
  });
}

export function codexProfile(host: ProfileHost): HarnessProfile {
  const home = harnessHomeOf({
    named: host.env[CODEX_HOME_VARIABLE],
    userHome: host.userHome,
    folder: '.codex',
  });
  return {
    variable: CODEX_HOME_VARIABLE,
    pointer: { kind: 'link', name: CODEX_AUTH_FILE, file: path.join(home, CODEX_AUTH_FILE) },
    bare: { args: codexBareWords, env: {}, kept: CODEX_PROFILE_NOTICE },
    login: [CODEX_BINARY, 'login'],
    telemetryKept: (text) => holdsBlock(text, CODEX_BLOCK),
    prepare: (input) => prepare(host, input),
  };
}
