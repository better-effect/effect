import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Agent } from './ports.ts';
import type { SessionDeps } from './session-kit.ts';
import { tried } from './try-op.ts';

export type Occupant =
  | { readonly ok: true; readonly agent: Agent | undefined }
  | { readonly ok: false; readonly why: string };
export type Proof = { readonly ok: true } | { readonly ok: false; readonly why: string };

export const UNPROVEN = 'the pane is not proven to hold an idle shell';

const SHELLS: readonly string[] = Object.freeze([
  'sh',
  'bash',
  'zsh',
  'fish',
  'dash',
  'ksh',
  'tcsh',
  'csh',
  'nu',
  'pwsh',
  'elvish',
]);

function herdrWhy(code: string): string {
  return `herdr: ${code}`;
}

function isShell(program: string): boolean {
  const name = program.replace(/^-/u, '').split('/').pop() ?? '';
  return SHELLS.includes(name);
}

export function occupantOf(deps: SessionDeps, paneID: string): Op<Occupant> {
  return op('pane-occupant')(async (ctx): Promise<Occupant> => {
    const byPane = await ctx.use(tried(deps.herdr.agent(paneID)));
    if (!byPane.ok) return { ok: false, why: herdrWhy(byPane.error.code) };
    const listed = await ctx.use(tried(deps.herdr.agents()));
    if (!listed.ok) return { ok: false, why: herdrWhy(listed.error.code) };
    return {
      ok: true,
      agent: byPane.value ?? listed.value.find((agent) => agent.paneId === paneID),
    };
  });
}

export function idleShell(deps: SessionDeps, paneID: string): Op<Proof> {
  return op('pane-idle-shell')(async (ctx): Promise<Proof> => {
    const found = await ctx.use(tried(deps.herdr.foreground(paneID)));
    if (!found.ok) return { ok: false, why: herdrWhy(found.error.code) };
    if (found.value === undefined) return { ok: false, why: UNPROVEN };
    const other = found.value.find((program) => !isShell(program));
    return other === undefined
      ? { ok: true }
      : { ok: false, why: `another program runs in the pane: ${other}` };
  });
}
