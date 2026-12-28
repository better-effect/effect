import type { InputBoxShape } from '@better-effect/zf-harness-contract';

export const GROK_INPUT_BOX: InputBoxShape = Object.freeze({
  open: Object.freeze(/^\s*╭─+╮$/u),
  first: Object.freeze(/^\s*│\s❯(?:\s(.*?))?\s*│$/u),
  more: Object.freeze(/^\s*│\s{3}(.*?)\s*│$/u),
  close: Object.freeze(/^\s*╰─.*╯$/u),
  footerMax: 2,
  busy: Object.freeze([
    Object.freeze(/Ctrl\+c:cancel/iu),
    Object.freeze(/\[stop\]/u),
    Object.freeze(/again to (?:quit|exit)/iu),
  ]),
});
