import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isArray, isRecord, isString, propertyOf } from '@better-effect/kernel/guards';
import type {
  HarnessHost,
  HarnessProfile,
  ProfilePrepareInput,
} from '@better-effect/zf-harness-contract';
import {
  extrasBlock,
  extrasOf,
  harnessHomeOf,
  joinedParts,
  notIsolated,
  rewriteProblem,
  rewriteToml,
  step,
  stillThere,
  tomlAt,
  readMarked,
  tomlText,
  withoutExtras,
} from '@better-effect/zf-harness-contract/otel';
import type { OwnedKeys, SetupError } from '@better-effect/zf-harness-contract/otel';
import { codexPromptWords, codexSkillsRead } from './bare-discovery.ts';
import { codexBareWords } from './bare.ts';
import { CODEX_BINARY } from './binary.ts';
import { CODEX_BLOCK, codexTelemetryKept, OTEL_OWNED, withoutOtel } from './otel/setup-codex.ts';

export const CODEX_HOME_VARIABLE = 'CODEX_HOME';
export const CODEX_AUTH_FILE = 'auth.json';
export const CODEX_PROFILE_NOTICE =
  'Codex starts in a profile home that the director owns. Nothing of your ~/.codex loads except the login, which the profile points at: no skill, plugin, hook, MCP server, memory, AGENTS.md or notify command. Codex reads ~/.agents/skills in every home, so the start of the director lists those skills once and turns each one off in the profile. A skill that you add there later loads until the next start of the director. It still loads the skills and the .codex config of the repo.';

const OWN_SKILLS =
  'config.toml of the profile is left as it is: it is no valid TOML, or its own settings clash with the list of the director (for example its own skills.config that is no [[skills.config]] list)';
const SKILLS_OWNED: OwnedKeys = Object.freeze([
  Object.freeze({
    path: Object.freeze(['skills', 'config']),
    entry: Object.freeze({
      texts: Object.freeze(['path']),
      fixed: Object.freeze({ enabled: false }),
    }),
  }),
]);
const OWNED: OwnedKeys = Object.freeze([...OTEL_OWNED, ...SKILLS_OWNED]);
const PROBE_SKILL = '/probe/SKILL.md';

type ProfileHost = Pick<HarnessHost, 'exec' | 'userHome' | 'env'>;

export function profileConfigText(current: string, files: readonly string[]): string {
  const tables = files.map(
    (file) => `[[skills.config]]\npath = ${tomlText(file)}\nenabled = false`,
  );
  const rest = withoutExtras(withoutOtel(current), SKILLS_OWNED);
  return joinedParts([rest, extrasBlock(tables), CODEX_BLOCK]);
}

function skillsOff(text: string): readonly string[] {
  const entries = tomlAt(extrasOf(text, SKILLS_OWNED), ['skills', 'config']);
  const paths = isArray(entries)
    ? entries.filter(isRecord).map((entry) => propertyOf(entry, 'path', isString))
    : [];
  return paths.filter(isString);
}

function prepare(
  host: ProfileHost,
  input: ProfilePrepareInput,
): Op<string | undefined, SetupError> {
  return op<{ errors: SetupError }>('codex-profile-prepare')(async (ctx) => {
    const { system, env } = input.setup;
    const file = path.join(env[CODEX_HOME_VARIABLE] ?? '', 'config.toml');
    const before = await ctx.use(step(readMarked(system, file)));
    const probe = profileConfigText(before, [PROBE_SKILL]);
    if (rewriteProblem({ before, after: probe, owned: OWNED }) !== undefined) return OWN_SKILLS;
    const words = codexPromptWords(codexBareWords(), []);
    const read = await ctx.use(codexSkillsRead(host, words, input.cwd, Number.POSITIVE_INFINITY));
    if (!read.ok) return `the skills of ~/.agents/skills are not listed: ${read.why}`;
    const current = await ctx.use(step(readMarked(system, file)));
    const off = new Set([...stillThere(system, skillsOff(current)), ...read.skills.items]);
    const after = profileConfigText(current, [...off].toSorted());
    const written = rewriteToml(system, { file, before: current, after, owned: OWNED });
    return (await ctx.use(written)) ? notIsolated(read.skills.dropped) : OWN_SKILLS;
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
    telemetryKept: codexTelemetryKept,
    prepare: (input) => prepare(host, input),
  };
}
