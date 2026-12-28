import type { HarnessBare, HarnessHost } from '@better-effect/zf-harness-contract';
import { codexDiscovery } from './bare-discovery.ts';

export const CODEX_BARE_NOTICE =
  'Codex starts with its hooks, plugins, apps, browser, computer use, memories, notify command and developer_instructions turned off. The director lists your user skills (the SKILL.md files under ~/.codex/skills and ~/.agents/skills) and the mcp_servers of ~/.codex/config.toml at each start and turns each one off, so no user skill and no user MCP server loads. When that listing fails the start goes on without those words, and Codex then loads them. It still loads the skills and the .codex config of the repo, a ~/.codex/AGENTS.md if you wrote one, and the usage export of the otel table.';
export const CODEX_NO_DEVELOPER_INSTRUCTIONS = 'developer_instructions=""';
export const CODEX_NO_NOTIFY = 'notify=[]';
export const CODEX_BARE_FEATURES: readonly string[] = Object.freeze(['hooks', 'memories']);

export function codexBareWords(): readonly string[] {
  return [
    ...CODEX_BARE_FEATURES.flatMap((feature) => ['--disable', feature]),
    '-c',
    CODEX_NO_DEVELOPER_INSTRUCTIONS,
    '-c',
    CODEX_NO_NOTIFY,
  ];
}

export function codexBareOf(host: Pick<HarnessHost, 'exec' | 'userHome' | 'env'>): HarnessBare {
  return Object.freeze({
    args: codexBareWords,
    env: Object.freeze({}),
    kept: CODEX_BARE_NOTICE,
    discover: codexDiscovery(host, codexBareWords),
  });
}
