# Audio prompts

The adapter advertises `promptCapabilities.audio` in ACP v1 and `session.prompt.audio` in ACP v2. Select a model whose Codex `inputModalities` includes `audio`.

Send a standard `audio` block with a MIME type and base64 data, or an embedded binary resource with an audio MIME type. WAV, MP3, M4A, WebM and Ogg are supported. Each inline data URL must fit within 50 MiB including the prefix and base64 encoding. Resource links remain links.

The adapter preserves the order of text and recordings in new turns, side conversations and steering requests. It rejects invalid audio, embedded video and unsupported model inputs before sending a turn to Codex. Inline recordings replay as ACP audio blocks. Only the [Codex input types](https://github.com/openai/codex/blob/rust-v0.178.0/codex-rs/app-server-protocol/schema/typescript/v2/UserInput.ts) available to the selected model can be sent.
