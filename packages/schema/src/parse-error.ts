// ParseError and formatIssues.
import { Tagged } from "@better-effect/core";
import type { TaggedConstructor } from "@better-effect/core";
import type { FormatIssuesOptions, Issue } from "./types.ts";

const ParseErrorBase: TaggedConstructor<"ParseError"> = Tagged("ParseError");

export class ParseError extends ParseErrorBase<{
  readonly issues: readonly Issue[];
  readonly message: string;
}> {}

const MAX_SHOWN = 80;
const UNREADABLE = "<unreadable>";

function show(value: unknown): string {
  if (typeof value === "string") {
    const text =
      value.length > MAX_SHOWN ? `${value.slice(0, MAX_SHOWN)}…` : value;
    return `'${text}'`;
  }
  let text: string;
  try {
    text =
      typeof value === "object" && value !== null
        ? (JSON.stringify(value) ?? String(value))
        : String(value);
  } catch {
    return UNREADABLE;
  }
  return text.length > MAX_SHOWN ? `${text.slice(0, MAX_SHOWN)}…` : text;
}

/** The value at `path`, own properties only; `undefined` when the path leads nowhere. */
function found(
  input: unknown,
  path: readonly PropertyKey[],
): { readonly text: string } | undefined {
  let current: unknown = input;
  for (const key of path) {
    if (
      typeof current !== "object" ||
      current === null ||
      !Object.hasOwn(current, key)
    ) {
      return undefined;
    }
    try {
      current = Reflect.get(current, key);
    } catch {
      return { text: UNREADABLE };
    }
  }
  return { text: show(current) };
}

export function formatIssues(
  issues: readonly Issue[],
  options?: FormatIssuesOptions,
): string {
  return issues
    .map((issue) => {
      const prefix =
        issue.path.length === 0 ? "" : `${issue.path.map(String).join(".")}: `;
      const line = `${prefix}${issue.message}`;
      if (options?.includeInput !== true) return line;
      const value = found(options.input, issue.path);
      return value === undefined ? line : `${line}, got ${value.text}`;
    })
    .join("\n");
}
