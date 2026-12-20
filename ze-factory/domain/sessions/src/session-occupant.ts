import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isShellName } from '@better-effect/zf-session-host-contract/internal/host-vocabulary.ts';
import type { Agent } from '@better-effect/zf-session-host-contract/internal/session-host.ts';
import type { SessionDeps } from './session-kit.ts';
import { tried } from '@better-effect/zf-model/internal/try-op.ts';

export type Occupant =
  | { readonly ok: true; readonly agent: Agent | undefined }
  | { readonly ok: false; readonly why: string };
export type Proof = { readonly ok: true } | { readonly ok: false; readonly why: string };

export const UNPROVEN = 'the terminal is not proven to hold an idle shell';

function coreWhy(code: string): string {
  return `herdr-core: ${code}`;
}

export function occupantOf(deps: SessionDeps, name: string): Op<Occupant> {
  return op('terminal-occupant')(async (ctx): Promise<Occupant> => {
    const found = await ctx.use(tried(deps.core.agent(name)));
    return found.ok
      ? { ok: true, agent: found.value }
      : { ok: false, why: coreWhy(found.error.code) };
  });
}

export function idleShell(deps: SessionDeps, name: string): Op<Proof> {
  return op('terminal-idle-shell')(async (ctx): Promise<Proof> => {
    const found = await ctx.use(tried(deps.core.foreground(name)));
    if (!found.ok) return { ok: false, why: coreWhy(found.error.code) };
    if (found.value === undefined) return { ok: false, why: UNPROVEN };
    const other = found.value.find((program) => !isShellName(program));
    return other === undefined
      ? { ok: true }
      : { ok: false, why: `another program runs in the terminal: ${other}` };
  });
}
