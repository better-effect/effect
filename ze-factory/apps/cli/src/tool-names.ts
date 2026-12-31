export const TOOLS = Object.freeze([
  'git',
  'gh',
  'hc',
  'herdr',
  'claude',
  'codex',
  'grok',
  'opencode',
] as const);

export type Tool = (typeof TOOLS)[number];
