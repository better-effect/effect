# Setup: the models

- Every GPT session runs `gpt-6-luna` with reasoning effort `high`. Never start or wake another GPT model.
- `gpt-6-luna` counts as top tier for plan review and code review.
- The top tier also has Opus. The recommended tier has Sonnet and DeepSeek.
- The fallback reviewers are Grok and DeepSeek.
- Grok is in no tier. A Grok session never plans and never reviews a plan. It reviews only as a fallback reviewer.
- A plan that an OpenAI model wrote goes to a Claude plan reviewer.
- The team uses no Gemini.
- The model of a scheduled pass: `gpt-6-luna`, high reasoning.
- The vendor of each model: `gpt-6-luna` is OpenAI. Sonnet and Opus are Anthropic. Grok is xAI. DeepSeek is DeepSeek.
