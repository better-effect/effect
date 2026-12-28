import { TRUST_PATTERN } from '../config.ts';
import { FIRST_PROMPT } from '../config.ts';

export function mcpConfigOf(url: string, token: string): string {
  const github = { type: 'http', url, headers: { Authorization: `Bearer ${token}` } };
  return `${JSON.stringify({ mcpServers: { github } }, null, 2)}\n`;
}

export function hookSettingsOf(command: string, asyncTool: boolean): string {
  const hook = { type: 'command', command };
  const Stop = [{ hooks: [hook] }];
  const PostToolUse = [{ hooks: [asyncTool ? { ...hook, async: true } : hook] }];
  return `${JSON.stringify({ hooks: { Stop, PostToolUse } }, null, 2)}\n`;
}

export function firstPromptOf(repository: string): string {
  return FIRST_PROMPT.join(' ').replaceAll('{repository}', repository);
}

export function isToken(text: string): boolean {
  return /^[A-Za-z0-9_-]{20,255}$/u.test(text);
}

export function startScript(line: string): string {
  return `#!/bin/sh\nexec ${line}\n`;
}

export function isSession(
  foreground: readonly string[] | undefined,
  binary: string,
  script: string,
): boolean {
  return (foreground ?? []).some(
    (word) =>
      word === binary ||
      word === script ||
      word.endsWith(`/${binary}`) ||
      word.includes(`${binary}-code`),
  );
}

export function trustKeys(screen: string): readonly string[] | undefined {
  const last = [...screen.matchAll(new RegExp(TRUST_PATTERN.source, 'gu'))].at(-1);
  if (last === undefined) return undefined;
  const dialog = screen.slice(last.index);
  if (!/enter to confirm/iu.test(dialog)) return undefined;
  return /❯\s*(?:\d+\.\s*)?No\b/u.test(dialog) ? ['down', 'enter'] : ['enter'];
}

export function summaryOf(questions: number | undefined, decisions: number | undefined): string {
  const count = (value: number | undefined): string =>
    value === undefined ? 'unknown' : String(value);
  return [
    '**The chat bridge started.**',
    '',
    `- Open questions that wait for the owner: **${count(questions)}**`,
    `- Decisions of the models that wait for approval: **${count(decisions)}**`,
    '',
    'Type here to answer. The session shows one question in one message.',
  ].join('\n');
}

export function allowedTools(server: string, names: readonly string[]): readonly string[] {
  return names.map((name) => `mcp__${server}__${name}`);
}
