import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { FinishDeps } from './finish-types.ts';

type Places = Pick<FinishDeps, 'mainClone' | 'env'>;

const TOKEN_START: Readonly<RegExp> = Object.freeze(
  /gh[opsur]_[\w.-]{16}|github_pat_\w{16}|sk-(?:ant|proj|or|svcacct)-[\w-]{16}|\bsk-[\w-]{16}|eyJ[\w-]{8}/u,
);
const TOKEN_END: Readonly<RegExp> = Object.freeze(/[^\w.-]/u);
const CUT_PLACE: Readonly<RegExp> = Object.freeze(/[\s"']/u);
const NO_CUT = '[not kept: no place to cut]\n';

function masked(text: string): string {
  const starts = new RegExp(TOKEN_START, 'gu');
  const ends = new RegExp(TOKEN_END, 'gu');
  const parts: string[] = [];
  let at = 0;
  for (let start = starts.exec(text); start !== null; start = starts.exec(text)) {
    ends.lastIndex = starts.lastIndex;
    const end = ends.exec(text)?.index ?? text.length;
    parts.push(text.slice(at, start.index), '[token]');
    at = end;
    starts.lastIndex = end;
  }
  return [...parts, text.slice(at)].join('');
}

export function publicText(d: Places, text: string): string {
  const home = d.env['HOME'] ?? '';
  const short = text.replaceAll(d.mainClone, '<clone>');
  return masked(home.length > 1 ? short.replaceAll(home, '~') : short);
}

function lastPart(text: string, max: number): string {
  if (text.length <= max) return text;
  const part = text.slice(-max);
  const place = part.search(CUT_PLACE);
  return place === -1 ? NO_CUT : part.slice(place);
}

export function keptText(d: Places, text: string, max: number): Op<string | undefined> {
  return op('wip-kept-text')(async (ctx) => {
    const cut = op('wip-mask')(async () => Promise.resolve(publicText(d, lastPart(text, max))));
    const done = await ctx.use(settle(cut));
    return done.kind === 'ok' ? done.value : undefined;
  });
}
