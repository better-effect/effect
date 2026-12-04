import type { NodeRecord } from '../../kit/ast.ts';
import type { Analysis, BodyEnv } from './body-env.ts';
import { Renderer } from './body-renderer.ts';
import { collect } from './body-walk.ts';
import type { GenSite } from './site.ts';

export { identifierName as nameOf } from '../../kit/ast.ts';
export { positionOk, inlinePositionOk } from './yield-shapes.ts';
export { collect, topYields } from './body-walk.ts';
export { calledText } from './operand-text.ts';
export type { Analysis, BodyEnv } from './body-env.ts';
export type { Collected } from './body-walk.ts';

/** Analyses one generator site: manual issues, a pending inner generator, or the rewritten body. */
export function analyzeSite(site: GenSite, env: BodyEnv): Analysis {
  const found = collect(site, env);
  if (found.issues.length > 0) return { kind: 'manual', nodes: found.issues };
  if (found.pending) return { kind: 'pending' };
  const renderer = new Renderer(env, site.fn['body'] as NodeRecord);
  const body = renderer.node(site.fn['body'] as NodeRecord);
  if (renderer.rejected.length > 0) return { kind: 'manual', nodes: renderer.rejected };
  if (renderer.calleePending) return { kind: 'pendingSpec' };
  return { kind: 'ok', state: renderer.state, body };
}
