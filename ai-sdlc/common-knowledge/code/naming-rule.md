# Naming rule

Pick a public name in this order, and write the reason next to every rename (audit: `docs/naming-audit/`):
  1. The platform or JS standard name, when the concept is the same.
  2. Else Effect's name, when a JS developer without an FP background reads it correctly and the meaning is the same (it helps migration).
  3. Else Rust's name, when it is clearer than both.
  4. A new name only with a written reason: Scala/FP vocabulary (`flatMap`, `Layer`, `Fiber`…), different semantics, a shape change (a function became an option), or a clash with a platform name (`TimeoutLimitError`).
