import type { Analysis, BodyEnv } from './body-env.ts';
import { Renderer } from './body-renderer.ts';
import { collect } from './body-walk.ts';
import type { GenSite } from './site.ts';
import { childOf } from '../../kit/node-guards.ts';

export { identifierName as nameOf } from '../../kit/ast.ts';
export { positionOk, inlinePositionOk } from './yield-shapes.ts';
export { collect, topYields } from './body-walk.ts';
export { calledText } from './operand-text.ts';
export type { Analysis, BodyEnv } from './body-env.ts';
export type { Collected } from './body-walk.ts';

export function analyzeSite(site: GenSite, env: BodyEnv): Analysis {
  const found = collect(site, env);
  if (found.issues.length > 0) return { kind: 'manual', nodes: found.issues };
  if (found.pending) return { kind: 'pending' };
  const bodyNode = childOf(site.fn, 'body');
  if (bodyNode === undefined) return { kind: 'manual', nodes: [site.fn] };
  const renderer = new Renderer(env, bodyNode);
  const body = renderer.node(bodyNode);
  if (renderer.rejected.length > 0) return { kind: 'manual', nodes: renderer.rejected };
  const callees = [...renderer.waitingCallees];
  if (callees.length > 0) return { kind: 'pendingSpec', callees };
  return { kind: 'ok', state: renderer.state, body };
}
