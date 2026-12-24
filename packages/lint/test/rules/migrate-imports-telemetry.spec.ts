import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { fixOf, whatOf } from '../support/catalogue-constants.ts';
import { migrateImportsRule } from '../../src/rules/migrate-imports.ts';
const lines = (...rows: string[]): string => rows.join('\n');

const OTEL_TRACER =
  "`trace.getTracer('billing')` for hand-written spans; in op code `traced('charge', op)` from `@better-effect/opentelemetry`";
const OTLP_TRACER =
  "`new NodeSDK({ spanProcessors: [new BatchSpanProcessor(new OTLPTraceExporter({ url }))], sampler })`; spans come from `traced('charge', op)`";
const NODE_SDK =
  'standard → `new NodeSDK({ resource, spanProcessors, metricReaders, logRecordProcessors }).start()` from `@opentelemetry/sdk-node`, shut down with `await sdk.shutdown()` (C24)';

const otelTracer = report('fallbackTelemetry', {
  api: 'opentelemetry.OtelTracer',
  replacement: OTEL_TRACER,
});
const nodeSdkLayer = report('fallbackTelemetry', {
  api: 'opentelemetry/NodeSdk.layer',
  replacement: NODE_SDK,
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
    errors: [nodeSdkLayer],
    output: null,
  },
  {
    name: '[OTI-08] a named import from the NodeSdk subpath is reported at its use',
    code: lines(
      "import { layer } from '@effect/opentelemetry/NodeSdk';",
      'export const sdk = layer(() => ({}));',
    ),
    errors: [nodeSdkLayer],
    output: null,
  },
  {
    name: '[OTI-09] a default import of the NodeSdk subpath is reported at its use',
    code: lines(
      "import NodeSdk from '@effect/opentelemetry/NodeSdk';",
      'export const sdk = NodeSdk.layer(() => ({}));',
    ),
    errors: [nodeSdkLayer],
    output: null,
  },
  {
    name: '[OTI-10] each use of a telemetry member is reported',
    code: lines(
      "import { OtelTracer } from '@effect/opentelemetry';",
      'export const layer = OtelTracer.layer;',
      'export const make = OtelTracer.make;',
    ),
    errors: [otelTracer, otelTracer],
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
    errors: [report('fallbackMember')],
    output: null,
  },
  {
    name: '[OTI-14] [regression] Resource of effect is not reported as the telemetry Resource',
    code: lines(
      "import * as Resource from 'effect/Resource';",
      'export const value = Resource.auto(load, policy);',
    ),
    errors: [report('fallbackMember', { api: 'Resource.auto', anchor: 'not-yet-covered' })],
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
