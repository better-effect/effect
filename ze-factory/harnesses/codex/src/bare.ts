import type { HarnessBare } from '@better-effect/zf-harness-contract';

export const CODEX_BARE_NOTICE =
  'Codex starts with its hooks, plugins, apps, browser, computer use, memories, notify command and developer_instructions turned off. It still loads what lives in its own home and cannot be turned off from a start: the user skills of ~/.codex/skills and ~/.agents/skills, the mcp_servers of its config.toml (the director cannot name them before the start) and a ~/.codex/AGENTS.md if you wrote one.';
export const CODEX_NO_DEVELOPER_INSTRUCTIONS = 'developer_instructions=""';
export const CODEX_NO_NOTIFY = 'notify=[]';
export const CODEX_BARE_FEATURES: readonly string[] = Object.freeze(['hooks', 'memories']);

export const codexBare: HarnessBare = Object.freeze({
  args: (): readonly string[] => [
    ...CODEX_BARE_FEATURES.flatMap((feature) => ['--disable', feature]),
    '-c',
    CODEX_NO_DEVELOPER_INSTRUCTIONS,
    '-c',
    CODEX_NO_NOTIFY,
  ],
  env: Object.freeze({}),
  kept: CODEX_BARE_NOTICE,
});
