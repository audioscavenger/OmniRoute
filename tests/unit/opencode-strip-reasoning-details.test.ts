import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { OpencodeExecutor } from "../../open-sse/executors/opencode.ts";

/**
 * Regression test for opencode-go reasoning_details rejection.
 *
 * Model `opencode-go/subq-savant-1.4-free` (and others on the chat surface)
 * rejects the `reasoning_details` field on assistant messages with 400:
 * "messages[N].reasoning_details: cannot preserve this message field across protocols;
 * stateful assistant history requires matching provider_metadata".
 * Even an empty array triggers the rejection. The field must be dropped on the
 * openai (Chat Completions) surface; openai-responses rebuilds into input[] via
 * sanitizeResponsesBody and claude may carry legitimate reasoning state.
 */
describe("OpencodeExecutor — strips reasoning_details (#reasoning-details-strip)", () => {
  const executor = new OpencodeExecutor("opencode-go");
  const CREDENTIALS = { apiKey: "k" } as Record<string, unknown>;

  function body() {
    return {
      model: "oc/subq-savant-1.4-free",
      stream: true,
      messages: [
        { role: "user", content: "hi" },
        {
          role: "assistant",
          content: null,
          tool_calls: [
            {
              id: "call_1",
              type: "function",
              function: { name: "test", arguments: "{}" },
            },
          ],
          reasoning_details: [
            {
              type: "reasoning.encrypted",
              id: "rs_abc",
              index: 0,
              opencode: { position: 0 },
            },
          ],
        },
        { role: "user", content: "next" },
      ],
    };
  }

  it("removes reasoning_details from messages in openai format", () => {
    // Force format to openai to trigger strip
    (executor as Record<string, unknown>)._requestFormat = "openai";

    const out = executor.transformRequest(
      "oc/subq-savant-1.4-free",
      body(),
      true,
      CREDENTIALS
    ) as Record<string, unknown>;

    assert.ok(Array.isArray(out.messages), "messages preserved");
    for (const msg of out.messages as Array<Record<string, unknown>>) {
      assert.equal(
        Object.prototype.hasOwnProperty.call(msg, "reasoning_details"),
        false,
        "messages[] must not carry reasoning_details"
      );
    }
  });

  it("preserves reasoning_content and reasoning fields", () => {
    (executor as Record<string, unknown>)._requestFormat = "openai";

    const b = body();
    const messages = b.messages as Array<Record<string, unknown>>;
    const assistantMsg = messages[1];
    assistantMsg.reasoning_content = "thinking...";
    assistantMsg.reasoning = "some reasoning";

    const out = executor.transformRequest(
      "oc/subq-savant-1.4-free",
      b,
      true,
      CREDENTIALS
    ) as Record<string, unknown>;

    const outMsgs = out.messages as Array<Record<string, unknown>>;
    const outAssistantMsg = outMsgs[1];

    assert.equal(outAssistantMsg.reasoning_content, "thinking...", "reasoning_content preserved");
    assert.equal(outAssistantMsg.reasoning, "some reasoning", "reasoning preserved");
  });

  it("is a no-op when reasoning_details is absent", () => {
    (executor as Record<string, unknown>)._requestFormat = "openai";
    const b = body();
    delete (b.messages as Array<Record<string, unknown>>)[1].reasoning_details;

    const out = executor.transformRequest(
      "oc/subq-savant-1.4-free",
      b,
      true,
      CREDENTIALS
    ) as Record<string, unknown>;

    assert.ok(Array.isArray(out.messages));
  });

  it("does NOT strip reasoning_details on non-openai surfaces", () => {
    // Force format to claude to check gate
    (executor as Record<string, unknown>)._requestFormat = "claude";

    const b = body();
    const out = executor.transformRequest(
      "oc/subq-savant-1.4-free",
      b,
      true,
      CREDENTIALS
    ) as Record<string, unknown>;

    const outMsgs = out.messages as Array<Record<string, unknown>>;
    assert.ok(
      Object.prototype.hasOwnProperty.call(outMsgs[1], "reasoning_details"),
      "reasoning_details should be preserved on non-openai surfaces"
    );
  });
});
