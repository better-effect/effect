import { childNodes, isRecord, parentOf, stringTextOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { listOf } from '../../kit/node-guards.ts';

export type DepReads = ReadonlySet<string> | 'whole';

function keyName(key: unknown, computed: unknown): string | undefined {
  if (!isRecord(key)) return undefined;
  if (computed !== true && key['type'] === 'Identifier') return String(key['name']);
  return stringTextOf(key);
}

function referencesOf(root: NodeRecord, name: string): NodeRecord[] {
  const found: NodeRecord[] = [];
  const visit = (node: NodeRecord): void => {
    if (node['type'] === 'Identifier' && node['name'] === name && isReference(node)) {
      found.push(node);
    }
    for (const child of childNodes(node)) visit(child);
  };
  visit(root);
  return found;
}

const KEYED_MEMBERS: ReadonlySet<string> = new Set([
  'PropertyDefinition',
  'MethodDefinition',
  'TSPropertySignature',
]);

function isShorthandValue(property: NodeRecord): boolean {
  return property['shorthand'] === true && parentOf(property)?.['type'] === 'ObjectExpression';
}

function isReference(node: NodeRecord): boolean {
  const parent = parentOf(node);
  if (parent === undefined) return true;
  const type = parent['type'];
  if (type === 'MemberExpression') return parent['object'] === node || parent['computed'] === true;
  if (type === 'Property' && parent['key'] === node && parent['computed'] !== true) {
    return isShorthandValue(parent);
  }
  if (KEYED_MEMBERS.has(String(type))) {
    return parent['key'] !== node || parent['computed'] === true;
  }
  return true;
}

class Reads {
  readonly names = new Set<string>();
  readonly body: NodeRecord;
  whole = false;

  constructor(fn: NodeRecord) {
    const body = fn['body'];
    this.body = isRecord(body) ? body : fn;
  }

  pattern(pattern: NodeRecord): void {
    const properties = pattern['properties'];
    if (!Array.isArray(properties)) return;
    for (const property of listOf(properties)) {
      if (!isRecord(property) || property['type'] !== 'Property') {
        this.whole = true;
        continue;
      }
      const name = keyName(property['key'], property['computed']);
      if (name === undefined) this.whole = true;
      else this.names.add(name);
    }
  }

  binding(target: unknown): void {
    if (!isRecord(target)) return;
    if (target['type'] === 'AssignmentPattern') {
      this.binding(target['left']);
      return;
    }
    if (target['type'] === 'ObjectPattern') this.pattern(target);
    else if (target['type'] === 'Identifier') this.alias(String(target['name']));
    else this.whole = true;
  }

  alias(name: string): void {
    for (const reference of referencesOf(this.body, name)) this.expression(reference);
  }

  expression(node: NodeRecord): void {
    const parent = parentOf(node);
    if (parent?.['type'] === 'MemberExpression' && parent['object'] === node) {
      const name = keyName(parent['property'], parent['computed']);
      if (name === undefined) this.whole = true;
      else this.names.add(name);
      return;
    }
    if (parent?.['type'] === 'VariableDeclarator' && parent['init'] === node) {
      const id = parent['id'];
      if (isRecord(id) && id['type'] === 'ObjectPattern') this.pattern(id);
      else this.whole = true;
      return;
    }
    this.whole = true;
  }
}

function contextReads(reads: Reads, name: string): void {
  for (const reference of referencesOf(reads.body, name)) {
    const parent = parentOf(reference);
    const member =
      parent?.['type'] === 'MemberExpression' && parent['object'] === reference
        ? keyName(parent['property'], parent['computed'])
        : undefined;
    if (parent === undefined || member === undefined || member === 'use') {
      reads.whole = true;
    } else if (member === 'deps') {
      reads.expression(parent);
    }
  }
}

function patternReads(reads: Reads, properties: readonly unknown[]): void {
  for (const property of properties) {
    if (!isRecord(property) || property['type'] !== 'Property') {
      reads.whole = true;
      continue;
    }
    const name = keyName(property['key'], property['computed']);
    if (name === undefined || name === 'use') reads.whole = true;
    else if (name === 'deps') reads.binding(property['value']);
  }
}

export function depReadsOf(fn: NodeRecord): DepReads {
  const reads = new Reads(fn);
  const params = fn['params'];
  const param: unknown = Array.isArray(params) ? params[0] : undefined;
  const context = isRecord(param) && param['type'] === 'AssignmentPattern' ? param['left'] : param;
  if (!isRecord(context)) return reads.names;
  if (context['type'] === 'Identifier') {
    contextReads(reads, String(context['name']));
  } else if (context['type'] === 'ObjectPattern' && Array.isArray(context['properties'])) {
    patternReads(reads, listOf(context['properties']));
  } else {
    reads.whole = true;
  }
  return reads.whole ? 'whole' : reads.names;
}
