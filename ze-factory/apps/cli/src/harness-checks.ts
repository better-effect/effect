import { all, map } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { limitText, lineOf, SHORT_LIMIT, within } from './check-line.ts';
import type { CheckID, CheckLimit, CheckLine } from './check-line.ts';
import { keyVariablesSet, unusableReasons } from '@better-effect/zf-harness-contract';
import type { HarnessPlugin, UnusableReason } from '@better-effect/zf-harness-contract';
import type { Environment } from '@better-effect/zf-model';
import { offerOf } from '@better-effect/zf-eligibility';
import type { ModelsPolicy, Offer } from '@better-effect/zf-eligibility';

export const PROBE_CONCURRENCY = 4;

export interface UsableHarness {
  readonly harness: HarnessPlugin;
  readonly version: string;
  readonly offer: Offer;
}
export interface HarnessChecksInput {
  readonly harnesses: readonly HarnessPlugin[];
  readonly policy: ModelsPolicy | undefined;
  readonly coreDouble: boolean;
  readonly hostName: string;
  readonly dryRun: boolean;
  readonly env: Environment;
  readonly restart?: boolean;
  readonly limit?: CheckLimit;
}
export interface HarnessChecks {
  readonly lines: readonly CheckLine[];
  readonly usable: readonly UsableHarness[];
  readonly leftOut: readonly string[];
}

interface Judged<B> {
  readonly line: CheckLine;
  readonly kept: B | undefined;
}
interface Probe<B> extends Judged<B> {
  readonly harness: HarnessPlugin;
}
interface Installed {
  readonly harness: HarnessPlugin;
  readonly version: string;
}
function probe<A, B>(
  harness: HarnessPlugin,
  id: CheckID,
  name: string,
  work: Op<A>,
  judge: (value: A) => Judged<B>,
  limit: CheckLimit,
): Op<Probe<B>> {
  const late = lineOf(
    id,
    `${harness.id} ${name}`,
    'WARN',
    `${harness.id} did not answer in ${limitText(limit)}; left out`,
  );
  return within(
    map(work, (value): Probe<B> => ({ harness, ...judge(value) })),
    { harness, line: late, kept: undefined },
    limit,
  );
}

function installedProbe(harness: HarnessPlugin, limit: CheckLimit): Op<Probe<string>> {
  const name = `${harness.id} installed`;
  return probe(
    harness,
    '8',
    'installed',
    harness.install.installed(),
    (version): Judged<string> =>
      version === undefined
        ? {
            line: lineOf('8', name, 'WARN', `not found. Docs: ${harness.install.docs}`),
            kept: undefined,
          }
        : { line: lineOf('8', name, 'OK', version), kept: version },
    limit,
  );
}

function loginProbe(harness: HarnessPlugin, limit: CheckLimit): Op<Probe<true>> {
  const name = `${harness.id} login`;
  return probe(
    harness,
    '10',
    'login',
    harness.auth.loginKind(),
    (kind): Judged<true> =>
      kind === 'subscription'
        ? { line: lineOf('10', name, 'OK', 'subscription'), kept: true }
        : {
            line: lineOf(
              '10',
              name,
              'WARN',
              `${harness.id} login is ${kind}; left out`,
              harness.auth.loginFix,
            ),
            kept: undefined,
          },
    limit,
  );
}

function modelsProbe(
  harness: HarnessPlugin,
  policy: ModelsPolicy,
  limit: CheckLimit,
): Op<Probe<Offer>> {
  const name = `${harness.id} models`;
  return probe(
    harness,
    '11',
    'models',
    harness.models.list(),
    (listed): Judged<Offer> => {
      const offer = offerOf(harness.models.normalize, listed, policy);
      return offer.kept.length === 0
        ? {
            line: lineOf(
              '11',
              name,
              'WARN',
              `no model to offer (listed ${String(listed.length)}, kept 0); left out`,
            ),
            kept: undefined,
          }
        : {
            line: lineOf(
              '11',
              name,
              'OK',
              `${String(offer.kept.length)} models: ${offer.kept.map((item) => item.model).join(', ')}`,
            ),
            kept: offer,
          };
    },
    limit,
  );
}

function keyLine(found: readonly HarnessPlugin[], env: Environment): CheckLine {
  const hits = keyVariablesSet(found, env);
  if (hits.length === 0) return lineOf('9', 'key variables', 'OK', 'none is set');
  const text = hits.map((hit) => `${hit.name} (${hit.harnesses.join(', ')})`).join(', ');
  return lineOf(
    '9',
    'key variables',
    'FAIL',
    text,
    `unset ${hits.map((hit) => hit.name).join(' ')}`,
  );
}

function reasonsOf(item: Installed, input: HarnessChecksInput): readonly UnusableReason[] {
  return unusableReasons(item.harness).filter(
    (reason) => !(input.coreDouble && reason === 'no-status-report'),
  );
}

function usableLine(item: Installed, reasons: readonly UnusableReason[]): readonly CheckLine[] {
  const id = item.harness.id;
  const onlyStatus = reasons.length === 1 && reasons[0] === 'no-status-report';
  return reasons.length === 0 || onlyStatus
    ? []
    : [
        lineOf(
          '8b',
          `${id} is usable`,
          'WARN',
          `${id} is not usable yet: ${reasons.join(', ')}; left out`,
        ),
      ];
}

function verifiedLines(
  found: readonly Installed[],
  input: HarnessChecksInput,
): { readonly lines: readonly CheckLine[]; readonly kept: readonly Installed[] } {
  if (input.dryRun) return { lines: [], kept: found };
  const marked = found.map((item) => ({
    item,
    reasons: reasonsOf(item, input),
    verified: item.harness.session.reportsStatus || input.coreDouble,
  }));
  const lines = marked.flatMap(({ item, reasons, verified }) => [
    verified
      ? lineOf('8b', `${item.harness.id} reports its status to ${input.hostName}`, 'OK', 'yes')
      : lineOf(
          '8b',
          `${item.harness.id} reports its status to ${input.hostName}`,
          'WARN',
          `${item.harness.id} does not report its status to ${input.hostName} yet; left out`,
        ),
    ...usableLine(item, reasons),
  ]);
  const kept = marked.filter(({ reasons }) => reasons.length === 0).map(({ item }) => item);
  const statusMissing = marked.some(({ verified }) => !verified);
  return {
    lines:
      kept.length === 0
        ? [
            ...lines,
            lineOf(
              '8b',
              'harnesses',
              'FAIL',
              statusMissing
                ? `no harness reports its status to ${input.hostName}`
                : 'no harness is usable',
            ),
          ]
        : lines,
    kept,
  };
}

export interface HarnessStage {
  readonly lines: readonly CheckLine[];
  readonly subscribed: readonly Installed[];
  readonly names: readonly HarnessPlugin[];
  readonly done: HarnessChecks | undefined;
}

function leftOf(
  names: readonly HarnessPlugin[],
  usable: readonly UsableHarness[],
): readonly string[] {
  return names
    .map((item) => item.id)
    .filter((id) => !usable.some((each) => each.harness.id === id));
}

interface Chain {
  readonly installed: Probe<string>;
  readonly login: Probe<true> | undefined;
}

function chainOf(item: HarnessPlugin, input: HarnessChecksInput, limit: CheckLimit): Op<Chain> {
  return op('harness-chain')(async (ctx) => {
    const installed = await ctx.use(installedProbe(item, limit));
    if (installed.kept === undefined) return { installed, login: undefined };
    const found = { harness: item, version: installed.kept };
    if (!input.dryRun && reasonsOf(found, input).length > 0) return { installed, login: undefined };
    return { installed, login: await ctx.use(loginProbe(item, limit)) };
  });
}

export function harnessProbes(input: HarnessChecksInput): Op<HarnessStage> {
  return op('harness-probes')(async (ctx) => {
    const limit = input.limit ?? SHORT_LIMIT;
    const chains = await ctx.use(
      all(
        input.harnesses.map((item) => chainOf(item, input, limit)),
        { concurrency: PROBE_CONCURRENCY },
      ),
    );
    const found = chains.flatMap(({ installed }) =>
      installed.kept === undefined ? [] : [{ harness: installed.harness, version: installed.kept }],
    );
    const lines: CheckLine[] = chains.map((chain) => chain.installed.line);
    const stop = (more: readonly CheckLine[], left: readonly string[]): HarnessStage => ({
      lines: [...lines, ...more],
      subscribed: [],
      names: [],
      done: { lines: [...lines, ...more], usable: [], leftOut: left },
    });
    if (found.length === 0) {
      return stop([lineOf('8', 'harnesses', 'FAIL', 'no harness is installed')], []);
    }
    const verified = verifiedLines(found, input);
    lines.push(...verified.lines);
    if (verified.kept.length === 0) return stop([], []);
    const names = verified.kept.map((item) => item.harness);
    lines.push(keyLine(names, input.env));
    const logins = names.map((item) => chains.find((chain) => chain.installed.harness === item));
    lines.push(
      ...logins.flatMap((chain) => (chain?.login === undefined ? [] : [chain.login.line])),
    );
    const subscribed = verified.kept.filter((_item, at) => logins[at]?.login?.kept === true);
    if (subscribed.length === 0) {
      return stop(
        [lineOf('10', 'harnesses', 'FAIL', 'no harness has a subscription login')],
        leftOf(names, []),
      );
    }
    return { lines, subscribed, names, done: undefined };
  });
}

export function harnessModels(input: HarnessChecksInput, staged: HarnessStage): Op<HarnessChecks> {
  return op('harness-models')(async (ctx) => {
    if (staged.done !== undefined) return staged.done;
    const limit = input.limit ?? SHORT_LIMIT;
    const { policy } = input;
    const lines = [...staged.lines];
    if (policy === undefined) return { lines, usable: [], leftOut: leftOf(staged.names, []) };
    const modelled = await ctx.use(
      all(
        staged.subscribed.map((item) => modelsProbe(item.harness, policy, limit)),
        { concurrency: PROBE_CONCURRENCY },
      ),
    );
    lines.push(...modelled.map((item) => item.line));
    const usable = staged.subscribed.flatMap((item, at) => {
      const offer = modelled[at]?.kept;
      return offer === undefined ? [] : [{ ...item, offer }];
    });
    const leftOut = leftOf(staged.names, usable);
    if (usable.length === 0) {
      return {
        lines: [...lines, lineOf('11', 'harnesses', 'FAIL', 'no model to offer')],
        usable,
        leftOut,
      };
    }
    return { lines, usable, leftOut };
  });
}

function checksOf(input: HarnessChecksInput): Op<HarnessChecks> {
  return op('harness-checks')(async (ctx) =>
    ctx.use(harnessModels(input, await ctx.use(harnessProbes(input)))),
  );
}

function toleratedLine(line: CheckLine): CheckLine {
  return line.name === 'harnesses' && line.level === 'FAIL'
    ? { ...line, level: 'WARN', stops: false }
    : line;
}

export function toleratedChecks(input: HarnessChecksInput, checked: HarnessChecks): HarnessChecks {
  return input.restart === true && checked.leftOut.length > 0
    ? { ...checked, lines: checked.lines.map(toleratedLine) }
    : checked;
}

export function harnessChecks(input: HarnessChecksInput): Op<HarnessChecks> {
  return map(checksOf(input), (checked) => toleratedChecks(input, checked));
}
