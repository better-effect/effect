import { MAPPING } from '@better-effect/lint/internal';
import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { join } from 'node:path';
import type { Ports } from '../ports.ts';
import { listMarkdownFiles, readOrEmpty } from '../project.ts';
import type { CheckFinding } from '../types.ts';

const IDENTIFIER = '[A-Za-z0-9_$]';

function mentionPattern(): RegExp {
  const keys = MAPPING.map((row) => row.key)
    .toSorted((a, b) => b.length - a.length)
    .map((key) => key.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`(?<!${IDENTIFIER})(?:${keys.join('|')})(?!${IDENTIFIER})`, 'g');
}

function longestMention(line: string, pattern: RegExp): string | undefined {
  const found = [...line.matchAll(pattern)].map((match) => match[0]);
  return found.toSorted((a, b) => b.length - a.length)[0];
}

function mentionsIn(file: string, text: string, pattern: RegExp): readonly CheckFinding[] {
  return text.split('\n').flatMap((line, index) => {
    const key = longestMention(line, pattern);
    if (key === undefined) return [];
    const message = `\`${key}\` is a retired Effect API. Update this text to the better-effect replacement.`;
    return [{ rule: 'CK-08', file, line: index + 1, message }];
  });
}

export const docMentions = (cwd: string, ports: Ports): Op<readonly CheckFinding[]> =>
  op('docMentions')(async (ctx): Promise<readonly CheckFinding[]> => {
    const pattern = mentionPattern();
    const found: CheckFinding[] = [];
    const listed = await ctx.use(listMarkdownFiles(cwd, ports));
    for (const file of listed) {
      found.push(...mentionsIn(file, await ctx.use(readOrEmpty(ports, join(cwd, file))), pattern));
    }
    return found;
  });
