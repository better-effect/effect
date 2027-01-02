import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { fixOf, whatOf } from '../support/catalogue-constants.ts';
import { fateOf } from '../../src/mapping.ts';
import { migrateImportsRule } from '../../src/rules/migrate-imports.ts';
const lines = (...rows: string[]): string => rows.join('\n');

const OTEL_TRACER =
  "`trace.getTracer('billing')` for hand-written spans; in op code `traced('charge', op)` from `@better-effect/opentelemetry`";
const OTLP_TRACER =
  "`new NodeSDK({ spanProcessors: [new BatchSpanProcessor(new OTLPTraceExporter({ url }))], sampler })`; spans come from `traced('charge', op)`";
const NODE_SDK =
  '`new NodeSDK({ resource, spanProcessors, metricReaders, logRecordProcessors }).start()` from `@opentelemetry/sdk-node`, shut down with `await sdk.shutdown()`';

const otelTracerData = {
  api: 'opentelemetry.OtelTracer',
  replacement: OTEL_TRACER,
};
const otelTracer = report('fallbackTelemetry', otelTracerData);
const nodeSDKLayer = report('fallbackTelemetry', {
  api: 'opentelemetry/NodeSdk.layer',
  replacement: NODE_SDK,
});
const NODE_SDK_MODULE = { api: 'opentelemetry/NodeSdk', replacement: NODE_SDK };
const nodeSDKModule = report('fallbackTelemetry', NODE_SDK_MODULE);

type Replacements = readonly (readonly [member: string, replacement: string])[];

const OPENTELEMETRY_BARREL: Replacements = [
  [
    'OtelLogger',
    "`logs.getLogger('billing').emit({ severityNumber: SeverityNumber.WARN, body: 'slow query' })` (`logs`, `SeverityNumber` from `@opentelemetry/api-logs`)",
  ],
  [
    'OtelMetrics',
    "`metrics.getMeter('billing').createCounter('invoices.sent').add(1)` (`metrics` from `@opentelemetry/api`)",
  ],
  ['OtelTracer', OTEL_TRACER],
  [
    'Resource',
    "`resourceFromAttributes({ [ATTR_SERVICE_NAME]: 'billing', [ATTR_SERVICE_VERSION]: '1.4.0' })` (`@opentelemetry/resources`, `@opentelemetry/semantic-conventions`)",
  ],
];

const OBSERVABILITY_BARREL: Replacements = [
  [
    'Otlp',
    '`new NodeSDK({ resource, spanProcessors, metricReaders, logRecordProcessors }).start()` from `@opentelemetry/sdk-node`',
  ],
  ['OtlpExporter', '`new BatchSpanProcessor(new OTLPTraceExporter({ url, headers }))`'],
  [
    'OtlpLogger',
    "`new BatchLogRecordProcessor(new OTLPLogExporter({ url }))`; emit with `logs.getLogger('billing').emit({ severityNumber, body })`",
  ],
  [
    'OtlpMetrics',
    '`new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter({ url }), exportIntervalMillis: 10_000 })`',
  ],
  [
    'OtlpProxy',
    "`app.post('/otlp/v1/:signal', (c) => proxy(collector + '/v1/' + c.req.param('signal'), { raw: c.req.raw, headers }))` with `hono/proxy`",
  ],
  [
    'OtlpResource',
    "`resourceFromAttributes({ [ATTR_SERVICE_NAME]: 'billing', [ATTR_SERVICE_VERSION]: '1.4.2' })`",
  ],
  ['OtlpSerialization', '`@opentelemetry/exporter-trace-otlp-http` (JSON OTLP over HTTP)'],
  ['OtlpTracer', OTLP_TRACER],
  [
    'PrometheusMetrics',
    '`new PrometheusExporter({ port: 9464 })` from `@opentelemetry/exporter-prometheus`, in `metricReaders`',
  ],
];

const SETUP_MODULES: Replacements = [
  ['NodeSdk', NODE_SDK],
  [
    'WebSdk',
    '`new TracerProvider({ resource, spanProcessors })` from `@opentelemetry/sdk-trace`, registered with `trace.setGlobalTracerProvider(provider)`; `MeterProvider` and `LoggerProvider` for the other signals',
  ],
];

const barrelCases = (source: string, module: string, rows: Replacements): InvalidCase[] =>
  rows.map(([member, replacement]) => {
    const data = { api: `${module}.${member}`, replacement };
    return {
      name: `[OTI-16] [regression] each use of ${member} from ${source} is reported at its position with its replacement`,
      code: lines(
        `import { ${member} } from '${source}';`,
        `export const first = ${member}.layer;`,
        `export const second = ${member}.make;`,
      ),
      errors: [
        reportAt('fallbackTelemetry', 2, 22, data),
        reportAt('fallbackTelemetry', 3, 23, data),
      ],
      output: null,
    };
  });

const subpathCases = (source: string, module: string, rows: Replacements): InvalidCase[] =>
  rows.map(([member, replacement]) => {
    const data = { api: `${module}/${member}.layer`, replacement };
    return {
      name: `[OTI-17] [regression] each use of the subpath ${source}/${member} is reported at its position with its replacement`,
      code: lines(
        `import * as telemetry from '${source}/${member}';`,
        'export const first = telemetry.layer;',
        'export const second = telemetry.layer;',
      ),
      errors: [
        reportAt('fallbackTelemetry', 2, 22, data),
        reportAt('fallbackTelemetry', 3, 23, data),
      ],
      output: null,
    };
  });

const valid: ValidCase[] = [
  {
    name: '[OTI-01] an unused telemetry import is neither reported nor removed',
    code: lines(
      "import { OtelTracer } from '@effect/opentelemetry';",
      "import { OtlpTracer } from 'effect/unstable/observability';",
    ),
  },
  {
    name: '[OTI-02] [regression] imports from other packages are not reported',
    code: lines(
      "import { NodeHttpClient } from '@effect/platform';",
      "import { thing } from '@effect/opentelemetry-extra';",
      'export const used = [NodeHttpClient.layer, thing];',
    ),
  },
  {
    name: '[OTI-03] [regression] a local that shadows the NodeSdk import is not reported',
    code: lines(
      "import * as NodeSdk from '@effect/opentelemetry/NodeSdk';",
      'export const read = (NodeSdk: { layer: number }) => NodeSdk.layer;',
    ),
  },
  {
    name: '[OTI-04] [regression] a string that names NodeSdk is not reported',
    code: "export const source = '@effect/opentelemetry/NodeSdk';",
  },
  {
    name: '[OTI-18] [regression] a bare local that shadows the NodeSdk import is not reported',
    code: lines(
      "import * as NodeSdk from '@effect/opentelemetry/NodeSdk';",
      'export const read = (NodeSdk: number) => NodeSdk;',
    ),
  },
  {
    name: '[OTI-19] [regression] a bare namespace of an effect module is not reported',
    code: lines("import * as Effect from 'effect/Effect';", 'export const value = Effect;'),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[OTI-05] a barrel member of the opentelemetry package is reported with its replacement',
    code: lines(
      "import { OtelTracer } from '@effect/opentelemetry';",
      'export const layer = OtelTracer.layer;',
    ),
    errors: [otelTracer],
    output: null,
  },
  {
    name: '[OTI-06] an aliased observability member in a type position is reported by its imported name',
    code: lines(
      "import { OtlpTracer as T } from 'effect/unstable/observability';",
      'export let layer: T.Layer | undefined;',
    ),
    errors: [
      report('fallbackTelemetry', {
        api: 'unstable/observability.OtlpTracer',
        replacement: OTLP_TRACER,
      }),
    ],
    output: null,
  },
  {
    name: '[OTI-07] a namespace import of the NodeSdk subpath is reported at its use',
    code: lines(
      "import * as NodeSdk from '@effect/opentelemetry/NodeSdk';",
      'export const sdk = NodeSdk.layer(() => ({}));',
    ),
    errors: [nodeSDKLayer],
    output: null,
  },
  {
    name: '[OTI-08] a named import from the NodeSdk subpath is reported at its use',
    code: lines(
      "import { layer } from '@effect/opentelemetry/NodeSdk';",
      'export const sdk = layer(() => ({}));',
    ),
    errors: [nodeSDKLayer],
    output: null,
  },
  {
    name: '[OTI-09] a default import of the NodeSdk subpath is reported at its use',
    code: lines(
      "import NodeSdk from '@effect/opentelemetry/NodeSdk';",
      'export const sdk = NodeSdk.layer(() => ({}));',
    ),
    errors: [nodeSDKLayer],
    output: null,
  },
  {
    name: '[OTI-10] [regression] each use of a telemetry member is reported at its position',
    code: lines(
      "import { OtelTracer } from '@effect/opentelemetry';",
      'export const layer = OtelTracer.layer;',
      'export const make = OtelTracer.make;',
    ),
    errors: [
      reportAt('fallbackTelemetry', 2, 22, otelTracerData),
      reportAt('fallbackTelemetry', 3, 21, otelTracerData),
    ],
    output: null,
  },
  {
    name: '[OTI-11] an effect member and a telemetry member in one file are both reported',
    code: lines(
      "import { Effect } from 'effect';",
      "import { OtelTracer } from '@effect/opentelemetry';",
      'export const parts = Effect.partition(xs, f);',
      'export const layer = OtelTracer.layer;',
    ),
    errors: [report('fallbackMember'), otelTracer],
    output: null,
  },
  {
    name: '[OTI-12] [regression] Layer.scoped keeps the report of an effect member',
    code: lines(
      "import * as Layer from 'effect/Layer';",
      'export const l = Layer.scoped(Svc, build);',
    ),
    errors: [report('fallbackMemberWithReplacement')],
    output: null,
  },
  {
    name: '[OTI-14] [regression] Resource of effect is not reported as the telemetry Resource',
    code: lines(
      "import * as Resource from 'effect/Resource';",
      'export const value = Resource.auto(load, policy);',
    ),
    errors: [
      report('fallbackMemberWithReplacement', {
        api: 'Resource.auto',
        anchor: 'not-yet-covered',
        module: 'Resource',
        replacement: fateOf('Resource')?.target ?? '',
      }),
    ],
    output: null,
  },
  {
    name: '[OTI-15] the subpath of a barrel module is reported with the replacement of that module',
    code: lines(
      "import * as OtlpTracer from 'effect/unstable/observability/OtlpTracer';",
      'export const layer = OtlpTracer.layer;',
    ),
    errors: [
      report('fallbackTelemetry', {
        api: 'unstable/observability/OtlpTracer.layer',
        replacement: OTLP_TRACER,
      }),
    ],
    output: null,
  },
  {
    name: '[OTI-20] a NodeSdk namespace that is exported as a value is reported at the identifier',
    code: lines(
      "import * as NodeSdk from '@effect/opentelemetry/NodeSdk';",
      'export const sdk = NodeSdk;',
    ),
    errors: [reportAt('fallbackTelemetry', 2, 20, NODE_SDK_MODULE)],
    output: null,
  },
  {
    name: '[OTI-21] a default import of NodeSdk that is passed as an argument is reported',
    code: lines(
      "import NodeSdk from '@effect/opentelemetry/NodeSdk';",
      'export const run = (start: (value: unknown) => void) => start(NodeSdk);',
    ),
    errors: [nodeSDKModule],
    output: null,
  },
  {
    name: '[OTI-22] an OtlpTracer namespace in an object property is reported with its replacement',
    code: lines(
      "import * as OtlpTracer from 'effect/unstable/observability/OtlpTracer';",
      'export const parts = { OtlpTracer };',
    ),
    errors: [
      report('fallbackTelemetry', {
        api: 'unstable/observability/OtlpTracer',
        replacement: OTLP_TRACER,
      }),
    ],
    output: null,
  },
  {
    name: '[OTI-23] an export of the NodeSdk local is reported',
    code: lines(
      "import * as NodeSdk from '@effect/opentelemetry/NodeSdk';",
      'export { NodeSdk as sdk };',
    ),
    errors: [nodeSDKModule],
    output: null,
  },
  {
    name: '[OTI-24] a type query on the NodeSdk namespace is reported',
    code: lines(
      "import * as NodeSdk from '@effect/opentelemetry/NodeSdk';",
      'export type Sdk = typeof NodeSdk;',
    ),
    errors: [nodeSDKModule],
    output: null,
  },
  {
    name: '[OTI-25] a computed access with a literal key on the NodeSdk namespace is reported as its member',
    code: lines(
      "import * as NodeSdk from '@effect/opentelemetry/NodeSdk';",
      "export const layer = NodeSdk['layer'];",
    ),
    errors: [nodeSDKLayer],
    output: null,
  },
  {
    name: '[CME-28] [regression] a computed access with a name that is no literal is reported as a use of the module',
    code: lines(
      "import * as NodeSdk from '@effect/opentelemetry/NodeSdk';",
      'export const layer = NodeSdk[name];',
    ),
    errors: [nodeSDKModule],
    output: null,
  },
  {
    name: '[OTI-26] a bare use and a member use of one import are each reported once',
    code: lines(
      "import * as NodeSdk from '@effect/opentelemetry/NodeSdk';",
      'export const parts = [NodeSdk, NodeSdk.layer];',
    ),
    errors: [nodeSDKModule, nodeSDKLayer],
    output: null,
  },
  {
    name: '[OTI-27] a bare namespace of the opentelemetry barrel is reported with no replacement',
    code: lines(
      "import * as Telemetry from '@effect/opentelemetry';",
      'export const value = Telemetry;',
    ),
    errors: [report('fallbackMember', { api: 'opentelemetry', anchor: 'not-yet-covered' })],
    output: null,
  },
  {
    name: '[OTI-28] a bare default import of the observability barrel is reported with no replacement',
    code: lines(
      "import Observability from 'effect/unstable/observability';",
      'export const value = Observability;',
    ),
    errors: [
      report('fallbackMember', { api: 'unstable/observability', anchor: 'not-yet-covered' }),
    ],
    output: null,
  },
  {
    name: '[OTI-29] a bare namespace of a subpath with no replacement row is reported',
    code: lines(
      "import * as Unlisted from '@effect/opentelemetry/Unlisted';",
      'export const value = Unlisted;',
    ),
    errors: [
      report('fallbackMember', { api: 'opentelemetry/Unlisted', anchor: 'not-yet-covered' }),
    ],
    output: null,
  },
  ...barrelCases('@effect/opentelemetry', 'opentelemetry', OPENTELEMETRY_BARREL),
  ...barrelCases('effect/unstable/observability', 'unstable/observability', OBSERVABILITY_BARREL),
  ...subpathCases('@effect/opentelemetry', 'opentelemetry', [
    ...OPENTELEMETRY_BARREL,
    ...SETUP_MODULES,
  ]),
  ...subpathCases('effect/unstable/observability', 'unstable/observability', OBSERVABILITY_BARREL),
];

runRuleCases(
  'migrate-imports telemetry',
  migrateImportsRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('migrate-imports telemetry message', () => {
  it('[OTI-13] the telemetry message names the API, the replacement and the guide section', () => {
    expect([
      whatOf('migrate-imports', 'fallbackTelemetry'),
      fixOf('migrate-imports', 'fallbackTelemetry'),
    ]).toStrictEqual([
      '`{{api}}` has no automatic migration',
      'Rewrite `{{api}}` by hand: {{replacement}}; see `#not-yet-covered`',
    ]);
  });
});
