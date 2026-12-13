# Assistant messages

For ACP v1 or v2, set `_meta["jaz.dev/assistant"]` to `true` in the client capabilities at initialization. This takes precedence over the AIR phase extension.

Live and replayed `agent_message_chunk` updates use the Codex item ID as `messageId`. When supplied by Codex, `_meta["jaz.dev/assistant"].phase` is `commentary`, `partial_answer` or `final_answer`. Missing phases leave the text unlabelled. Only public reasoning summaries appear as thought chunks.

Append chunks for each message in the active turn. If Codex corrects an item's text or phase on completion, `_meta["jaz.dev/assistant"].replace` is `true` and the chunk replaces the entire item. Replay sends the corrected item once. Turn completion determines success independently of the phase.

Clients that omit the capability retain their usual ACP or AIR updates.
