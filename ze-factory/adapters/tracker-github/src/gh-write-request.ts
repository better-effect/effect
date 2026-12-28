import { API_ORIGIN } from './gh-request.ts';
import type { GhRequest } from './gh-request.ts';
import { projectOf } from './gh-project.ts';

const FILE_MARK = '@';

type FieldFlag = '-f' | '-F';

interface Shape {
  readonly path: Readonly<RegExp>;
  readonly flag: FieldFlag;
  readonly names: readonly string[];
}

const COMMENT: Shape = Object.freeze({
  path: Object.freeze(/^repos\/[\w.-]+\/[\w.-]+\/issues\/\d+\/comments$/u),
  flag: '-F',
  names: Object.freeze(['body']),
});
const REF: Shape = Object.freeze({
  path: Object.freeze(/^repos\/[\w.-]+\/[\w.-]+\/git\/refs$/u),
  flag: '-f',
  names: Object.freeze(['ref', 'sha']),
});
const ASSIGNEE: Shape = Object.freeze({
  path: Object.freeze(/^repos\/[\w.-]+\/[\w.-]+\/issues\/\d+\/assignees$/u),
  flag: '-f',
  names: Object.freeze(['assignees[]']),
});
const SHAPES: readonly Shape[] = Object.freeze([COMMENT, REF, ASSIGNEE]);

export interface GhWriteRequest {
  readonly request: GhRequest;
  readonly bodyFile: string | undefined;
}

interface Field {
  readonly flag: string;
  readonly name: string;
  readonly value: string;
}

interface Scan {
  readonly path: string;
  readonly headed: boolean;
  readonly filter: string | undefined;
  readonly fields: readonly Field[];
}

function pairsOf(words: readonly string[]): readonly Field[] {
  const fields: Field[] = [];
  for (let at = 0; at < words.length; at += 2) {
    const text = words[at + 1] ?? '';
    const cut = text.indexOf('=');
    fields.push({ flag: words[at] ?? '', name: text.slice(0, cut), value: text.slice(cut + 1) });
  }
  return fields;
}

function scanOf(args: readonly string[]): Scan | undefined {
  const [command, ...words] = args;
  if (command !== 'api') return undefined;
  const headed = words[0] === '-i';
  const [path = '', ...rest] = headed ? words.slice(1) : words;
  const hasFilter = rest.at(-2) === '--jq';
  return {
    path,
    headed,
    filter: hasFilter ? rest.at(-1) : undefined,
    fields: pairsOf(hasFilter ? rest.slice(0, -2) : rest),
  };
}

function shapeOf({ path, fields }: Scan): Shape | undefined {
  const shape = SHAPES.find((each) => each.path.test(path));
  if (shape?.names.length !== fields.length) return undefined;
  const fits = fields.every(
    ({ flag, name }, at) => flag === shape.flag && name === shape.names[at],
  );
  return fits ? shape : undefined;
}

function bodyOf(fields: readonly Field[]): string {
  const pairs = fields.map(({ name, value }) =>
    name.endsWith('[]') ? [name.slice(0, -2), [value]] : [name, value],
  );
  return JSON.stringify(Object.fromEntries(pairs));
}

type Content = Pick<GhWriteRequest, 'bodyFile'> & { readonly body: string | undefined };

function contentOf(shape: Shape, fields: readonly Field[]): Content | undefined {
  if (shape !== COMMENT) return { body: bodyOf(fields), bodyFile: undefined };
  const file = fields[0]?.value ?? '';
  if (!file.startsWith(FILE_MARK)) return undefined;
  return { body: undefined, bodyFile: file.slice(FILE_MARK.length) };
}

export function writeRequestOf(args: readonly string[]): GhWriteRequest | undefined {
  const scan = scanOf(args);
  const shape = scan === undefined ? undefined : shapeOf(scan);
  if (scan === undefined || shape === undefined) return undefined;
  const { path, headed, filter, fields } = scan;
  const project = projectOf(filter);
  const content = contentOf(shape, fields);
  if (project === undefined || content === undefined) return undefined;
  const request = {
    url: `${API_ORIGIN}/${path}`,
    method: 'POST',
    etag: undefined,
    body: content.body,
    headed,
    paged: false,
    project,
    filtered: filter !== undefined,
    write: true,
  } as const;
  return { request, bodyFile: content.bodyFile };
}
