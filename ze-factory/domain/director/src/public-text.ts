import type { FinishDeps } from './finish-types.ts';

const TOKENS: Readonly<RegExp> = Object.freeze(
  /gh[opsur]_[\w.-]{16,}|github_pat_\w{16,}|sk-(?:ant|proj|or|svcacct)-[\w-]{16,}|\bsk-[\w-]{16,}|eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/u,
);

export function publicText(d: Pick<FinishDeps, 'mainClone' | 'env'>, text: string): string {
  const home = d.env['HOME'] ?? '';
  const short = text.replaceAll(d.mainClone, '<clone>');
  const local = home.length > 1 ? short.replaceAll(home, '~') : short;
  return local.replaceAll(new RegExp(TOKENS, 'gu'), '[token]');
}
