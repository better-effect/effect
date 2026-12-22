import { FIRST_PROMPT } from '../config.ts';

export function mcpConfigOf(url: string, token: string): string {
  const github = { type: 'http', url, headers: { Authorization: `Bearer ${token}` } };
  return `${JSON.stringify({ mcpServers: { github } }, null, 2)}\n`;
}

export function hookSettingsOf(command: string): string {
  const stop = [{ hooks: [{ type: 'command', command }] }];
  return `${JSON.stringify({ hooks: { Stop: stop } }, null, 2)}\n`;
}

export function firstPromptOf(repository: string): string {
  return FIRST_PROMPT.join(' ').replaceAll('{repository}', repository);
}

export function isToken(text: string): boolean {
  return /^[A-Za-z0-9_-]{20,255}$/u.test(text);
}
