# Clean room

Never copy code, comments or doc text from upstream Effect. Describe behaviour in our own words. Familiar public names for the same concept are fine. The clean-room check (<action>build:clean-room-check</action>) fails on any normalised line of 40 or more characters shared with upstream. Never rename an export or rewrite a line only to dodge that check. When the shared line is a generic TypeScript-compiler-API or plain-JS idiom, add one exact entry to `tools/scripts/clean-room-allow.json` with the reason `generic TS-API idiom; Q137 rule; #<issue>` (or `generic JS idiom; Q137 rule; #<issue>`); never a pattern. A TypeScript-annotated form of such an idiom gets the same exact entry with the reason `generic TS idiom; #<issue>`. Any other overlap is a `QUESTION` (`ai-sdlc/common-knowledge/questions/`), and a person decides.

<setup>

- `ai-sdlc/setup/build.md`

</setup>
