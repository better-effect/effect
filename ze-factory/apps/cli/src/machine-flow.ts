import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { EXIT } from '@better-effect/zf-model';
import { ContributeExit } from './exit-report.ts';
import type { InstallPlan } from './tool-install.ts';
import { TOOLS } from './tool-names.ts';
import type { Tool } from './tool-names.ts';

export interface Selection {
  readonly mode: 'doctor' | 'install' | 'update' | 'start';
  readonly targets: readonly Tool[];
  readonly harnesses: readonly Tool[];
  readonly saved: readonly Tool[];
}

export type Inspection =
  | { readonly kind: 'missing' }
  | { readonly kind: 'ready' | 'error' | 'login'; readonly detail: string };

export interface MachinePorts {
  readonly interactive: boolean;
  readonly ask: (question: string) => Op<string | undefined>;
  readonly out: (line: string) => void;
  readonly inspect: (tool: Tool, auth: boolean) => Op<Inspection>;
  readonly plan: (tool: Tool, mode: 'install' | 'update') => Op<InstallPlan>;
  readonly execute: (command: readonly string[]) => Op<boolean>;
  readonly signIn: (tool: Tool) => Op<boolean>;
}

const REQUIRED: readonly Tool[] = Object.freeze(['git', 'gh', 'hc']);

function problem(message: string, code: number = EXIT.check): ContributeExit {
  return new ContributeExit({ code, line: `contribute: ${message}` });
}

function confirm(ports: MachinePorts, question: string): Op<void, ContributeExit> {
  return op<{ errors: ContributeExit }>('machine-confirm')(async (ctx) => {
    if (!ports.interactive)
      return ctx.fail(problem('run pnpm contribute in a terminal to approve machine changes'));
    const answer = await ctx.use(ports.ask(`${question} [y/N]`));
    if (answer === undefined || !['yes', 'y'].includes(answer.trim().toLowerCase()))
      return ctx.fail(problem('setup declined', EXIT.declined));
  });
}

function choices(input: Selection, ports: MachinePorts): Op<readonly Tool[], ContributeExit> {
  return op<{ errors: ContributeExit }>('machine-selection')(async (ctx) => {
    if (input.mode !== 'start' || input.saved.length > 0 || !ports.interactive) return input.saved;
    const available = input.harnesses.join(', ');
    const picked = await ctx.use(
      ports.ask(
        `Harnesses to prepare (${
          available
        }, comma-separated). Enter keeps installed tools or proposes defaults:`,
      ),
    );
    if (picked === undefined) return ctx.fail(problem('input ended', EXIT.declined));
    const words = picked.trim() === '' ? [] : picked.split(',').map((word) => word.trim());
    const wanted = input.harnesses.filter((id) => words.includes(id));
    if (wanted.length !== words.length)
      return ctx.fail(problem(`choose each harness once from ${available}`, EXIT.usage));
    return wanted;
  });
}

interface Check {
  readonly tool: Tool;
  readonly auth: boolean;
  readonly status: Inspection;
}

function examine(ports: MachinePorts, tool: Tool, auth: boolean): Op<Check> {
  return op('machine-inspect')(async (ctx) => {
    const status = await ctx.use(ports.inspect(tool, auth));
    const detail = status.kind === 'missing' ? 'not installed' : status.detail;
    ports.out(`  ${status.kind.padEnd(8)}${tool.padEnd(10)}${detail}`);
    return { tool, auth, status };
  });
}

function scopeOf(input: Selection, selected: readonly Tool[]): readonly Tool[] {
  if (input.mode === 'start')
    return [...REQUIRED, ...(selected.length === 0 ? input.harnesses : selected)];
  if (input.targets.length === 0) return TOOLS;
  if (input.mode === 'install' && input.targets.includes('herdr')) return [...input.targets, 'hc'];
  return input.targets;
}

function firstRun(candidates: readonly Check[]): readonly Check[] {
  const ready = candidates.filter((item) => item.status.kind === 'ready');
  if (ready.length > 0) return ready;
  const installed = candidates.filter((item) => item.status.kind === 'login');
  if (installed.length > 0) return installed;
  const defaults = candidates.filter(
    (item) => ['claude', 'codex'].includes(item.tool) && item.status.kind === 'missing',
  );
  return defaults.length > 0 ? defaults : candidates.slice(0, 1);
}

function inventory(input: Selection, ports: MachinePorts): Op<readonly Check[], ContributeExit> {
  return op<{ errors: ContributeExit }>('machine-inventory')(async (ctx) => {
    const selected = await ctx.use(choices(input, ports));
    const scope = scopeOf(input, selected);
    const checks: Check[] = [];
    const maintenance = input.mode === 'update' || input.mode === 'install';
    const discover = selected.length === 0 && !maintenance;
    const signIns = new Set(['gh', ...selected, ...input.targets]);
    for (const id of TOOLS) {
      if (!scope.includes(id)) continue;
      const auth = input.mode !== 'update' && (signIns.has(id) || discover);
      checks.push(await ctx.use(examine(ports, id, auth)));
    }
    if (maintenance) return checks;
    const required = checks.filter((check) => REQUIRED.includes(check.tool));
    const candidates = checks.filter((check) => input.harnesses.includes(check.tool));
    const chosen = discover
      ? firstRun(candidates)
      : candidates.filter((check) => selected.includes(check.tool));
    return [...required, ...chosen];
  });
}

function plansFor(ports: MachinePorts, changes: readonly Check[], mode: 'update' | 'install') {
  return op('machine-plans')(async (ctx) => {
    const plans: { change: Check; plan: InstallPlan }[] = [];
    for (const change of changes) {
      const plan = await ctx.use(ports.plan(change.tool, mode));
      ports.out(`  ${change.tool} · ${plan.detail}`);
      if (plan.command.length === 0) continue;
      ports.out(`    ${JSON.stringify(plan.command)}`);
      plans.push({ change, plan });
    }
    return plans;
  });
}

function install(
  checks: readonly Check[],
  ports: MachinePorts,
  update: boolean,
): Op<readonly Check[], ContributeExit> {
  return op<{ errors: ContributeExit }>('machine-install')(async (ctx) => {
    const mode = update ? 'update' : 'install';
    const changes = checks.filter((check) => update !== (check.status.kind === 'missing'));
    if (changes.length === 0) return checks;
    const plans = await ctx.use(plansFor(ports, changes, mode));
    if (plans.length === 0) return ctx.fail(problem('complete manual setup above and retry'));
    const verb = update ? 'Update' : 'Install';
    const names = plans.map(({ change }) => change.tool).join(', ');
    await ctx.use(confirm(ports, `${verb} ${names}?`));
    const verified = checks.filter((check) => !changes.includes(check));
    for (const { plan, change } of plans) {
      if (!(await ctx.use(ports.execute(plan.command))))
        return ctx.fail(problem(`${change.tool} installer failed. Run pnpm contribute --doctor`));
      const after = await ctx.use(examine(ports, change.tool, change.auth));
      if (after.status.kind === 'missing' || after.status.kind === 'error')
        return ctx.fail(problem(`${change.tool} was not verified. Check PATH and retry`));
      verified.push(after);
    }
    if (plans.length !== changes.length)
      return ctx.fail(problem('complete manual setup above and retry'));
    return verified;
  });
}

function authenticate(check: Check, ports: MachinePorts): Op<void, ContributeExit> {
  return op<{ errors: ContributeExit }>('machine-sign-in')(async (ctx) => {
    if (check.status.kind !== 'login') return;
    await ctx.use(confirm(ports, `Open ${check.tool} sign-in using ${check.status.detail}?`));
    if (!(await ctx.use(ports.signIn(check.tool))))
      return ctx.fail(problem(`${check.tool} sign-in did not finish`));
    const verified = await ctx.use(examine(ports, check.tool, true));
    if (verified.status.kind !== 'ready')
      return ctx.fail(problem(`could not verify ${check.tool} sign-in`));
  });
}

export function guideMachine(input: Selection, ports: MachinePorts): Op<number, ContributeExit> {
  return op<{ errors: ContributeExit }>('machine-guide')(async (ctx) => {
    ports.out('Checking this machine');
    const checks = await ctx.use(inventory(input, ports));
    if (input.mode === 'doctor') {
      if (checks.some((check) => check.status.kind !== 'ready'))
        return ctx.fail(
          problem('setup incomplete. Run pnpm contribute in a terminal for guided setup'),
        );
      return EXIT.ok;
    }
    if (
      input.mode === 'update' &&
      input.targets.length > 0 &&
      checks.some((check) => check.status.kind === 'missing')
    )
      return ctx.fail(problem('install missing tools before updating them'));
    if (input.mode !== 'update' && checks.some((check) => check.status.kind === 'error'))
      return ctx.fail(problem('a tool could not be verified. Resolve the checks above and retry'));
    const verified = await ctx.use(install(checks, ports, input.mode === 'update'));
    for (const item of verified) await ctx.use(authenticate(item, ports));
    ports.out(input.mode === 'start' ? 'Machine ready. Continuing startup.' : 'Setup complete.');
    return EXIT.ok;
  });
}
