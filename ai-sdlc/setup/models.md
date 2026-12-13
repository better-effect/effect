# Setup: the models

- Every GPT session runs `gpt-6-luna` with reasoning effort `high`. Never start or wake another GPT model.
- Every model may take every state. No model has a tier.
- The fallback reviewers are Grok and DeepSeek.
- A plan that an OpenAI model wrote goes to a Claude plan reviewer.
- The team uses no Gemini.
- The vendor of each model: `gpt-6-luna` is OpenAI. Sonnet and Opus are Anthropic. Grok is xAI. DeepSeek is DeepSeek. GLM is Z.ai.
- Find the vendor by the start of the model id: `gpt-` is OpenAI, `claude-` is Anthropic, `grok-` is xAI, `deepseek-` is DeepSeek, `glm-` is Z.ai. For example, `glm-5.3-flash` is Z.ai. A model id with another start has no vendor here: ask a person before you review.
- Same-vendor reviewer: Anthropic. An Anthropic model (Opus, Sonnet, Haiku) may review work by an Anthropic model. Haiku is Anthropic. Never review your own work still holds.
