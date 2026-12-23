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

export function startScript(line: string): string {
  return `#!/bin/sh\n${line}\n`;
}

export function isSession(foreground: readonly string[] | undefined, binary: string): boolean {
  return (foreground ?? []).some(
    (word) => word === binary || word.endsWith(`/${binary}`) || word.includes(`${binary}-code`),
  );
}

export function summaryOf(questions: number | undefined, decisions: number | undefined): string {
  const count = (value: number | undefined): string =>
    value === undefined ? 'unknown' : String(value);
  return [
    'The chat bridge started.',
    `Open questions that wait for the owner: ${count(questions)}.`,
    `Decisions of the models that wait for approval: ${count(decisions)}.`,
    'Type here to answer. The session shows one question in one message.',
  ].join('\n');
}
