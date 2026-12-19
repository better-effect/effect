import { all, map, orElse, timeout } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { constant, firstLine, lateLine, limitText, lineOf } from './check-line.ts';
import type { CheckID, CheckLine } from './check-line.ts';
import { keyVariablesSet } from './harness/index.ts';
import { CHECK_LIMIT_MS } from './model.ts';
import type { Environment, HarnessKind } from './model.ts';
import { offerOf } from './models-policy.ts';
import type { ModelsPolicy, Offer } from './models-policy.ts';
import type { HarnessPort, HerdrPort } from './ports.ts';

export const PROBE_CONCURRENCY = 4;
export const LOGIN_FIXES: Readonly<Record<HarnessKind, string>> = Object.freeze({
  claude: 'claude auth login',
  codex: 'codex login',
  opencode: 'opencode auth login',
  grok: 'grok login',
});

export interface UsableHarness {
  readonly harness: HarnessPort;
  readonly version: string;
  readonly offer: Offer;
}
export interface HarnessChecksInput {
  readonly harnesses: readonly HarnessPort[];
  readonly policy: ModelsPolicy | undefined;
  readonly herdr: HerdrPort;
  readonly herdrReady: boolean;
  readonly herdrDouble: boolean;
  readonly dryRun: boolean;
  readonly env: Environment;
}
export interface HarnessChecks {
  readonly lines: readonly CheckLine[];
  readonly usable: readonly UsableHarness[];
  readonly integrationsToInstall: readonly HarnessKind[];
}

interface Judged<B> {
  readonly line: CheckLine;
  readonly kept: B | undefined;
}
interface Probe<B> extends Judged<B> {
  readonly harness: HarnessPort;
}
interface Installed {
  readonly harness: HarnessPort;
  readonly version: string;
}
interface IntegrationRead {
  readonly lines: readonly CheckLine[];
  readonly install: readonly HarnessKind[];
}

function probe<A, B>(
  harness: HarnessPort,
  id: CheckID,
  name: string,
  work: Op<A>,
  judge: (value: A) => Judged<B>,
): Op<Probe<B>> {
  const late = lineOf(
    id,
    `${harness.kind} ${name}`,
    'WARN',
    `${harness.kind} did not answer in ${limitText()}; left out`,
  );
  return timeout(
    map(work, (value) => ({ harness, ...judge(value) })),
    CHECK_LIMIT_MS,
    { orElse: () => constant('probe-late', { harness, line: late, kept: undefined }) },
  );
}

function installedProbe(harness: HarnessPort): Op<Probe<string>> {
  const name = `${harness.kind} installed`;
  return probe(harness, '8', 'installed', harness.installed(), (version): Judged<string> =>
    version === undefined
      ? { line: lineOf('8', name, 'WARN', `not found. Docs: ${harness.docs}`), kept: undefined }
      : { line: lineOf('8', name, 'OK', version), kept: version },
  );
}

function loginProbe(harness: HarnessPort): Op<Probe<true>> {
  const name = `${harness.kind} login`;
  return probe(harness, '10', 'login', harness.loginKind(), (kind): Judged<true> =>
    kind === 'subscription'
      ? { line: lineOf('10', name, 'OK', 'subscription'), kept: true }
      : {
          line: lineOf(
            '10',
            name,
            'WARN',
            `${harness.kind} login is ${kind}; left out`,
            LOGIN_FIXES[harness.kind],
          ),
          kept: undefined,
        },
  );
}

function modelsProbe(harness: HarnessPort, policy: ModelsPolicy): Op<Probe<Offer>> {
  const name = `${harness.kind} models`;
  return probe(harness, '11', 'models', harness.models(), (listed): Judged<Offer> => {
    const offer = offerOf(harness.kind, listed, policy);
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
  });
}

function integrationLines(herdr: HerdrPort, kinds: readonly HarnessKind[]): Op<IntegrationRead> {
  const failed = (detail: string): IntegrationRead => ({
    lines: [lineOf('12', 'herdr integrations', 'FAIL', detail)],
    install: [],
  });
  const read = map(herdr.integrations(), (list): IntegrationRead => {
    const states = kinds.map((kind) => {
      const entry = list.find((item) => item.kind === kind);
      return { kind, current: entry !== undefined && entry.installed && !entry.outdated };
    });
    return {
      lines: states.map(({ kind, current }) =>
        current
          ? lineOf('12', `${kind} integration`, 'OK', 'installed')
          : lineOf('12', `${kind} integration`, 'WARN', 'will install'),
      ),
      install: states.filter(({ current }) => !current).map(({ kind }) => kind),
    };
  });
  const guarded = orElse(read, (error) =>
    constant('integrations-failed', failed(firstLine(error.message))),
  );
  return timeout(guarded, CHECK_LIMIT_MS, {
    orElse: () =>
      constant('integrations-late', failed(lateLine('12', 'herdr integrations').detail)),
  });
}

function keyLine(found: readonly HarnessPort[], env: Environment): CheckLine {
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

function verifiedLines(
  found: readonly Installed[],
  input: HarnessChecksInput,
): { readonly lines: readonly CheckLine[]; readonly kept: readonly Installed[] } {
  if (input.dryRun) return { lines: [], kept: found };
  const marked = found.map((item) => ({
    item,
    verified: item.harness.verifiedWithHerdr || input.herdrDouble,
  }));
  const lines = marked.map(({ item, verified }) =>
    verified
      ? lineOf('8b', `${item.harness.kind} verified with Herdr`, 'OK', 'yes')
      : lineOf(
          '8b',
          `${item.harness.kind} verified with Herdr`,
          'WARN',
          `${item.harness.kind} is not verified with Herdr yet; left out`,
        ),
  );
  const kept = marked.filter(({ verified }) => verified).map(({ item }) => item);
  return {
    lines:
      kept.length === 0
        ? [...lines, lineOf('8b', 'harnesses', 'FAIL', 'no harness is verified with Herdr')]
        : lines,
    kept,
  };
}

export function harnessChecks(input: HarnessChecksInput): Op<HarnessChecks> {
  return op('harness-checks')(async (ctx) => {
    const installed = await ctx.use(
      all(input.harnesses.map(installedProbe), { concurrency: PROBE_CONCURRENCY }),
    );
    const found = installed.flatMap(({ harness, kept }) =>
      kept === undefined ? [] : [{ harness, version: kept }],
    );
    const lines: CheckLine[] = installed.map((item) => item.line);
    if (found.length === 0) {
      return {
        lines: [...lines, lineOf('8', 'harnesses', 'FAIL', 'no harness is installed')],
        usable: [],
        integrationsToInstall: [],
      };
    }
    const verified = verifiedLines(found, input);
    lines.push(...verified.lines);
    if (verified.kept.length === 0) return { lines, usable: [], integrationsToInstall: [] };
    const names = verified.kept.map((item) => item.harness);
    lines.push(keyLine(names, input.env));
    const logins = await ctx.use(all(names.map(loginProbe), { concurrency: PROBE_CONCURRENCY }));
    lines.push(...logins.map((item) => item.line));
    const subscribed = verified.kept.filter((_item, at) => logins[at]?.kept === true);
    if (subscribed.length === 0) {
      return {
        lines: [...lines, lineOf('10', 'harnesses', 'FAIL', 'no harness has a subscription login')],
        usable: [],
        integrationsToInstall: [],
      };
    }
    const { policy } = input;
    if (policy === undefined) return { lines, usable: [], integrationsToInstall: [] };
    const modelled = await ctx.use(
      all(
        subscribed.map((item) => modelsProbe(item.harness, policy)),
        { concurrency: PROBE_CONCURRENCY },
      ),
    );
    lines.push(...modelled.map((item) => item.line));
    const usable = subscribed.flatMap((item, at) => {
      const offer = modelled[at]?.kept;
      return offer === undefined ? [] : [{ ...item, offer }];
    });
    if (usable.length === 0) {
      return {
        lines: [...lines, lineOf('11', 'harnesses', 'FAIL', 'no model to offer')],
        usable,
        integrationsToInstall: [],
      };
    }
    if (!input.herdrReady || input.dryRun) return { lines, usable, integrationsToInstall: [] };
    const integrations = await ctx.use(
      integrationLines(
        input.herdr,
        usable
          .filter((item) => item.harness.herdrIntegration !== false)
          .map((item) => item.harness.kind),
      ),
    );
    return {
      lines: [...lines, ...integrations.lines],
      usable,
      integrationsToInstall: integrations.install,
    };
  });
}
