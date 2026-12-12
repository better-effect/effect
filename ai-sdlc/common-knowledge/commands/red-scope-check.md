# The test-scope check

- <action>build:red-scope-check</action>. Give it the newest RED commit.
- It checks the files that changed from the fork point with main up to that commit. The word "since" in its output names that commit.
- The pass: the line `RED scope (Q42, Q43): all files changed since <sha> are in scope`, and exit code 0.
- It lists each file that is out of scope. It must list none.

<setup>

- `ai-sdlc/setup/build.md`

</setup>
