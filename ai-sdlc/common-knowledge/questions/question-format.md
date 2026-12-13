# The format of a question to a person

- Title: `## Q<n>: <title> (#issue, PR, priority)`.
- The id `Q<n>`: the next number after the newest question in the question queue. See `ai-sdlc/common-knowledge/places/decision-log.md` and `ai-sdlc/common-knowledge/places/key-issues.md`.
- "In plain words": what is blocked and why, as short bullets. Define every term. Say what it blocks.
- "Effect": how Effect does it, in our own words, with the docs URL or the source path. Or "none applies".
- "JS / platform" and "Rust": a short sample each. Or "none applies".
- "Options, ranked for AI": 2 to 5 options, best first. Each has its own code sample, or a text sample for a process question. Each has one `AI:` line that says how well an agent understands and uses it.
- "Recommendation": with the reason, and what changes after the answer.
- The last line gives the reply format: `Q<n> A`.
