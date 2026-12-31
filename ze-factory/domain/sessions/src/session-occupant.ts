import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isNotFound, isShellName } from '@better-effect/zf-session-host-contract';
import type { Agent } from '@better-effect/zf-session-host-contract';
import { POLL_MS, SHELL_WAIT_MS } from './session-kit.ts';
import type { SessionDeps } from './session-kit.ts';
import { tried } from '@better-effect/zf-model';

export type Occupant =
  | { readonly ok: true; readonly agent: Agent | undefined }
  | { readonly ok: false; readonly why: string };
export type Proof =
  | { readonly ok: true }
  | { readonly ok: false; readonly why: string; readonly gone?: true };

export const UNPROVEN = 'the terminal is not proven to hold an idle shell';

function coreWhy(deps: Pick<SessionDeps, 'core'>, code: string): string {
  return `${deps.core.name}: ${code}`;
}

export function occupantOf(deps: SessionDeps, name: string): Op<Occupant> {
  return op('terminal-occupant')(async (ctx): Promise<Occupant> => {
    const found = await ctx.use(tried(deps.core.agent(name)));
    return found.ok
      ? { ok: true, agent: found.value }
      : { ok: false, why: coreWhy(deps, found.error.code) };
  });
}

export function idleShell(deps: SessionDeps, name: string): Op<Proof> {
  return op('terminal-idle-shell')(async (ctx): Promise<Proof> => {
    const found = await ctx.use(tried(deps.core.foreground(name)));
    if (!found.ok) {
      const why = coreWhy(deps, found.error.code);
      return isNotFound(found.error.code) ? { ok: false, why, gone: true } : { ok: false, why };
    }
    if (found.value === undefined) return { ok: false, why: UNPROVEN };
    const other = found.value.find((program) => !isShellName(program));
    return other === undefined
      ? { ok: true }
      : { ok: false, why: `another program runs in the terminal: ${other}` };
  });
}

export function shellUp(deps: SessionDeps, slot: string): Op<Proof> {
  return op('start-shell-up')(async (ctx): Promise<Proof> => {
    const until = deps.clock.now() + SHELL_WAIT_MS;
    for (;;) {
      const proof = await ctx.use(idleShell(deps, slot));
      if (proof.ok || proof.why !== UNPROVEN || deps.clock.now() >= until) return proof;
      await deps.clock.sleep(POLL_MS, { signal: ctx.signal });
    }
  });
}
