import path from 'node:path';
import { recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { RunFiles } from '@better-effect/zf-state';
import { planHeadingsOf } from './measure-kit.ts';

const LIST_BLOCK: Readonly<RegExp> = Object.freeze(/\bPUBLIC_ENTRIES\b[^=]*=[^[]*\[([^\]]*)\]/u);
const SOURCE: Readonly<RegExp> = Object.freeze(/^([a-z0-9@][\w@./-]*?)\/src\//u);

export interface PublicList {
  readonly file: string;
  readonly text: string;
}

function once(names: readonly (string | undefined)[]): readonly string[] {
  return [...new Set(names.filter((name): name is string => name !== undefined))].toSorted();
}

export function publicPackagesOf(listText: string): readonly string[] {
  const block = LIST_BLOCK.exec(listText)?.[1] ?? '';
  return once(
    [...block.matchAll(/['"]([a-z0-9@][\w@./-]*?)\/src\/[^'"]+['"]/gu)].map((found) => found[1]),
  );
}

export function sourcePackagesOf(issueText: string): readonly string[] {
  return once(planHeadingsOf(issueText).map((heading) => SOURCE.exec(heading.path)?.[1]));
}

function dutyOf(folder: string, listed: boolean): string {
  return listed
    ? `- \`${folder}\` has public exports. For each name that its entry exports and that stands in a source file that the plan touches, plan the doc block of \`ai-sdlc/repository/knowledge/code.md\`. For each public export that changes, plan the API report \`${folder}/etc/${path.posix.basename(folder)}.api.md\`, the page of the package with a sample that runs, and a changeset.`
    : `- \`${folder}\` has no entry in the list. Plan no doc block there: the lint rule \`no-comments\` refuses it.`;
}

export function publicDutyRows(list: PublicList, issueText: string): readonly string[] {
  const known = publicPackagesOf(list.text);
  if (known.length === 0) return [];
  return [
    '',
    '## Doc blocks, API reports and samples',
    '',
    `The packages with public exports, from \`PUBLIC_ENTRIES\` of \`${list.file}\`: ${known.map((name) => `\`${name}\``).join(', ')}.`,
    ...sourcePackagesOf(issueText).map((folder) => dutyOf(folder, known.includes(folder))),
  ];
}

export function publicDutyIn(
  context: { readonly files: RunFiles; readonly publicEntries?: string },
  tree: string,
  issueText: string,
): Op<readonly string[]> {
  return op('public-duty')(async (ctx) => {
    const file = context.publicEntries;
    if (file === undefined) return [];
    const text = await ctx.use(
      recover(context.files.readText(`${tree}/${file}`), {
        StateError: (): undefined => undefined,
      }),
    );
    return publicDutyRows({ file, text: text ?? '' }, issueText);
  });
}
