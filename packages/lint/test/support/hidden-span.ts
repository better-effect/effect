import type { ValidCase } from '../harness.ts';

type HiddenBy = 'parameter' | 'constant' | 'namespace' | 'nestedVar';

interface HiddenForm {
  readonly by: HiddenBy;
  readonly title: string;
  readonly importLine: string;
  readonly open: readonly string[];
  readonly span: string;
}

const FORMS: readonly HiddenForm[] = [
  {
    by: 'parameter',
    title: 'a parameter hides the import',
    importLine: "import { withSpan } from '@better-effect/opentelemetry';",
    open: ['export function go(withSpan: Local) {'],
    span: 'withSpan',
  },
  {
    by: 'constant',
    title: 'a const hides the renamed import',
    importLine: "import { withSpan as span } from '@better-effect/opentelemetry';",
    open: ['export function go(local: Local) {', '  const span = local;'],
    span: 'span',
  },
  {
    by: 'namespace',
    title: 'a parameter hides the kit namespace',
    importLine: "import * as otel from '@better-effect/kit/opentelemetry';",
    open: ['export function go(otel: { readonly withSpan: Local }) {'],
    span: 'otel.withSpan',
  },
  {
    by: 'nestedVar',
    title: 'a var in a nested block hides the import',
    importLine: "import { withSpan } from '@better-effect/opentelemetry';",
    open: [
      'export function go(local: Local) {',
      '  if (local.length > 0) {',
      '    var withSpan = local;',
      '  }',
    ],
    span: 'withSpan',
  },
];

export function hiddenSpanCases(
  ids: Readonly<Record<HiddenBy, string>>,
  setup: readonly string[],
  statements: (span: string) => readonly string[],
): ValidCase[] {
  return FORMS.map((form) => ({
    name: `[${ids[form.by]}] valid, ${form.title}`,
    code: [
      form.importLine,
      ...setup,
      'type Local = (...args: readonly unknown[]) => unknown;',
      ...form.open,
      ...statements(form.span).map((statement) => `  ${statement}`),
      '}',
    ].join('\n'),
  }));
}
