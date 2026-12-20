export const MODEL_VENDORS: readonly (readonly [Readonly<RegExp>, string])[] = Object.freeze([
  Object.freeze([Object.freeze(/^claude/u), 'anthropic'] as const),
  Object.freeze([Object.freeze(/^(?:gpt|codex|o\d)/u), 'openai'] as const),
  Object.freeze([Object.freeze(/^grok/u), 'xai'] as const),
  Object.freeze([Object.freeze(/^glm/u), 'zhipu'] as const),
  Object.freeze([Object.freeze(/^gemini/u), 'google'] as const),
]);

export function vendorOfModel(model: string): string | undefined {
  return MODEL_VENDORS.find(([pattern]) => pattern.test(model))?.[1];
}
