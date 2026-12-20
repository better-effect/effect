import { err, ok, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { HarnessPlugin } from '../contract.ts';
import { OtelReportError } from '../otel/index.ts';
import type { UsageFiles } from '../otel/index.ts';
import { MEMORY_BIN, MEMORY_HOME, memorySetup } from './memory-system.ts';
import type { MemorySetup } from './memory-system.ts';

export interface KitOtel {
  readonly seed: Readonly<Record<string, string>>;
}

interface OtelCase {
  readonly index: number;
  readonly name: string;
  readonly check: () => Promise<string | undefined>;
}

async function failedStep(step: Op<void, unknown>, name: string): Promise<string | undefined> {
  return (await run(step)).kind === 'ok' ? undefined : `${name} failed`;
}

function bedOf(plugin: HarnessPlugin, seed: Readonly<Record<string, string>>): MemorySetup {
  return memorySetup(seed, {
    executable: (target) => target === `${MEMORY_BIN}/${plugin.install.command}`,
  });
}

function namesCase(plugin: HarnessPlugin): string | undefined {
  const { telemetry, usage } = plugin;
  if (telemetry.id !== plugin.id) return `the telemetry id ${telemetry.id} is not ${plugin.id}`;
  if (telemetry.displayName !== plugin.displayName)
    return `the telemetry name ${telemetry.displayName} is not ${plugin.displayName}`;
  if (usage.harness !== plugin.id) return `the usage harness ${usage.harness} is not ${plugin.id}`;
  return usage.vendor.trim() === '' ? 'the usage vendor is blank' : undefined;
}

async function blankCheckCase(plugin: HarnessPlugin): Promise<string | undefined> {
  const bed = bedOf(plugin, {});
  const failed = await failedStep(plugin.telemetry.check(bed.setup), 'the check on a blank home');
  if (failed !== undefined) return failed;
  const named = bed.lines.some(
    (line) => line.startsWith('FAIL ') && line.includes(plugin.displayName),
  );
  return named && bed.setup.report.failed
    ? undefined
    : `the check on a blank home printed ${JSON.stringify(bed.lines)}, not a FAIL line that names ${plugin.displayName}`;
}

async function enableCase(
  plugin: HarnessPlugin,
  seed: Readonly<Record<string, string>>,
): Promise<string | undefined> {
  const bed = bedOf(plugin, seed);
  const { telemetry } = plugin;
  const enabled = await failedStep(telemetry.enable(bed.setup), 'the enable');
  if (enabled !== undefined) return enabled;
  bed.lines.length = 0;
  const checked = await failedStep(telemetry.check(bed.setup), 'the check after enable');
  if (checked !== undefined) return checked;
  const passed = bed.lines.length === 1 && bed.lines[0]?.startsWith(`OK   ${plugin.displayName}`);
  if (passed !== true || bed.setup.report.failed)
    return `the check after enable printed ${JSON.stringify(bed.lines)}`;
  const after = JSON.stringify([...bed.files.entries()]);
  bed.lines.length = 0;
  const again = await failedStep(telemetry.enable(bed.setup), 'the second enable');
  if (again !== undefined) return again;
  if (bed.lines.length > 0) return `the second enable printed ${JSON.stringify(bed.lines)}`;
  return JSON.stringify([...bed.files.entries()]) === after
    ? undefined
    : 'the second enable wrote a file';
}

async function restoreCase(
  plugin: HarnessPlugin,
  seed: Readonly<Record<string, string>>,
): Promise<string | undefined> {
  const bed = bedOf(plugin, seed);
  const enabled = await failedStep(plugin.telemetry.enable(bed.setup), 'the enable');
  if (enabled !== undefined) return enabled;
  const disabled = await failedStep(plugin.telemetry.disable(bed.setup), 'the disable');
  if (disabled !== undefined) return disabled;
  const changed = Object.entries(seed).find(([file, text]) => bed.files.get(file) !== text);
  return changed === undefined ? undefined : `disable did not give back ${changed[0]}`;
}

function recordingFiles(touched: string[]): UsageFiles {
  const missing = (file: string): OtelReportError =>
    new OtelReportError({ message: `the kit has no store at ${file}` });
  return {
    queryRows: (file) => {
      touched.push(file);
      return err(missing(file));
    },
    nestedFiles: (root) => {
      touched.push(root);
      return ok([]);
    },
    readLines: (file) => {
      touched.push(file);
      return err(missing(file));
    },
  };
}

async function usageCase(plugin: HarnessPlugin): Promise<string | undefined> {
  const touched: string[] = [];
  const files = recordingFiles(touched);
  if (plugin.usage.sources({}, files).length > 0) return 'a usage source exists without a home';
  for (const source of plugin.usage.sources({ HOME: MEMORY_HOME }, files)) {
    const result = await run(source(0));
    if (result.kind !== 'ok' || result.value.length > 0)
      return 'a usage source gives events for an absent store';
  }
  const outside = touched.find((file) => !file.startsWith(`${MEMORY_HOME}/`));
  return outside === undefined ? undefined : `a usage source touched ${outside}, outside the home`;
}

export function otelCases(plugin: HarnessPlugin, otel: KitOtel | undefined): readonly OtelCase[] {
  const seed = otel?.seed ?? {};
  return [
    {
      index: 12,
      name: 'the telemetry target and the usage entry carry the id and the display name of the plugin',
      check: async () => Promise.resolve(namesCase(plugin)),
    },
    {
      index: 13,
      name: 'the telemetry check on a blank home fails with a line that names the harness',
      check: async () => blankCheckCase(plugin),
    },
    {
      index: 14,
      name: 'the telemetry enable then check passes, and a second enable writes nothing',
      check: async () => enableCase(plugin, seed),
    },
    {
      index: 15,
      name: 'the telemetry disable after enable gives the seeded files back byte for byte',
      check: async () => restoreCase(plugin, seed),
    },
    {
      index: 16,
      name: 'the usage sources give no event for an absent store and touch no path outside the home',
      check: async () => usageCase(plugin),
    },
  ];
}
