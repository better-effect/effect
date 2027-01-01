import { parseArgs } from 'node:util';
import { err, ok, settleSync } from '@better-effect/kernel';
import type { OpResult } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { UsageError } from '@better-effect/zf-model';
import type { Flags } from '@better-effect/zf-model';
import { parseFlags } from './flags.ts';
import { TOOLS } from './tool-names.ts';
import type { Tool } from './tool-names.ts';

interface Command {
  readonly mode: (typeof MODES)[keyof typeof MODES] | 'start';
  readonly targets: readonly Tool[];
  readonly flags: Flags;
}

function refuse(message: string): OpResult<never, UsageError> {
  return err(new UsageError({ message }));
}

export function parseCommand(args: readonly string[]): OpResult<Command, UsageError> {
  const commands = args.filter((word): word is keyof typeof MODES => Object.hasOwn(MODES, word));
  const mode = commands[0];
  if (mode === undefined) {
    const run = parseFlags(args);
    return run.kind === 'ok' ? ok({ mode: 'start', targets: [], flags: run.value }) : run;
  }
  if (commands.length !== 1 || args.includes('--')) return refuse('choose one maintenance command');
  return maintenance(args, mode);
}

const MODES = Object.freeze({
  '--migrate-labels': 'migrate-labels',
  '--apply-label-migration': 'apply-label-migration',
  '--undo-label-migration': 'undo-label-migration',
  '--labels': 'labels',
  '--sync-labels': 'sync-labels',
  '--install': 'install',
  '--doctor': 'doctor',
  '--update': 'update',
} as const);

function maintenance(
  args: readonly string[],
  mode: keyof typeof MODES,
): OpResult<Command, UsageError> {
  const result = settleSync(() =>
    parseArgs({
      args: [...args],
      allowPositionals: true,
      strict: true,
      options: {
        config: { type: 'string' },
        'migrate-labels': { type: 'boolean' },
        'apply-label-migration': { type: 'boolean' },
        'undo-label-migration': { type: 'boolean' },
        labels: { type: 'boolean' },
        'sync-labels': { type: 'boolean' },
        doctor: { type: 'boolean' },
        install: { type: 'boolean' },
        update: { type: 'boolean' },
      },
    }),
  );
  if (result.kind !== 'ok') return refuse(errorMessage(result.defect));
  const { values, positionals } = result.value;
  const list = positionals[0];
  if (
    positionals.length > 1 ||
    (list !== undefined &&
      ((mode !== '--install' && mode !== '--update') || args[args.indexOf(mode) + 1] !== list))
  ) {
    return refuse('only --install and --update accept one comma-separated tool list');
  }
  const selected = toolsOf(list);
  if (selected.kind !== 'ok') return selected;
  const parsed = parseFlags(values.config === undefined ? [] : [`--config=${values.config}`]);
  if (parsed.kind !== 'ok') return parsed;
  return ok({ mode: MODES[mode], targets: selected.value, flags: parsed.value });
}

function toolsOf(list: string | undefined): OpResult<readonly Tool[], UsageError> {
  const targets: Tool[] = [];
  for (const name of list?.split(',') ?? []) {
    const tool = TOOLS.find((id) => id === name);
    if (tool === undefined || targets.includes(tool))
      return refuse(`choose each tool once from ${TOOLS.join(', ')}`);
    targets.push(tool);
  }
  return ok(targets);
}
