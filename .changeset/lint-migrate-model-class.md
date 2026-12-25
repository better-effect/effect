---
'@better-effect/lint': patch
---

`migrate-schema` reports an Effect `Model.Class` and leaves its text as it is. The migrate rules no longer take a local name for an Effect import when a `var` of a nested block declares it, and they still see the import in a `switch` expression whose cases declare the same name. They also no longer take a local namespace, enum, import alias or declared function for the import of the same name. The rules that look for runtime globals, such as `no-runtime-sniffing`, now also report a global beside a namespace that holds only types and import aliases that it does not export.
