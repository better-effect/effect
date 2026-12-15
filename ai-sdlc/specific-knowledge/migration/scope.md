# Scope

. Library code, tests (specs and test helpers) and `tools/scripts` are all in scope. Converting a touched test file is RED work, because test files are frozen for GREEN. RED review checks it. Where a test runner forces raw code, the planner raises a `QUESTION`. Nobody widens the border. The `tools/scripts` group converts last, in the order of the dogfood epic (`ai-sdlc/specific-knowledge/places/key-issues.md`). Within it, gate scripts convert one at a time, each with its gate kept green.
