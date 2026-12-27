import path from 'node:path';
import type { HarnessHost } from '@better-effect/zf-harness-contract';

export function claudeConfigDir(host: Pick<HarnessHost, 'env' | 'userHome'>): string {
  const named = (host.env['CLAUDE_CONFIG_DIR'] ?? '').trim();
  return named === '' ? path.join(host.userHome, '.claude') : named;
}

export function claudeSettingsPath(host: Pick<HarnessHost, 'env' | 'userHome'>): string {
  return path.join(claudeConfigDir(host), 'settings.json');
}
