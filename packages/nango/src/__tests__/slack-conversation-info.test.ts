import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { Nango } from "@nangohq/node";
import { getSlackConversationInfo, isNangoProxyError, NangoProxyFailureError } from "../index.js";

test("looks up one Slack conversation through the Nango SDK", async (t) => {
  const requests: Array<{
    method: string | undefined;
    url: string | undefined;
    connection: string | string[] | undefined;
    provider: string | string[] | undefined;
  }> = [];
  const malformedReplies = [
    "unexpected response",
    {},
    { unrelated: true },
    { ok: true },
    { ok: true, channel: {} },
    { ok: false },
  ];
  const responses = [
    { status: 200, data: { ok: true, channel: { id: "CDEMO", name: "pilot", is_channel: true, is_member: true } } },
    { status: 200, data: { ok: false, error: "missing_scope" } },
    ...malformedReplies.map((data) => ({ status: 200, data })),
    { status: 429, data: { ok: false, error: "ratelimited" } },
  ];
  const server = createServer((request, response) => {
    requests.push({
      method: request.method,
      url: request.url,
      connection: request.headers["connection-id"],
      provider: request.headers["provider-config-key"],
    });
    const fixture = responses.shift();
    response.writeHead(fixture?.status ?? 500, { "content-type": "application/json" });
    response.end(JSON.stringify(fixture?.data ?? null));
  });
  server.listen(0, "127.0.0.1");
  t.after(() => {
    server.closeAllConnections();
    return new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  });
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  const client = new Nango({ host: `http://127.0.0.1:${address.port}`, secretKey: "synthetic-key" });
  const input = { connectionId: "demo-connection", providerConfigKey: "slack-demo", channelId: "CDEMO" };

  const channel = await getSlackConversationInfo(client, input);
  assert.deepEqual(channel, {
    status: 200,
    data: { ok: true, channel: { id: "CDEMO", name: "pilot", is_channel: true, is_member: true } },
  });
  assert.deepEqual(await getSlackConversationInfo(client, input), {
    status: 200, data: { ok: false, error: "missing_scope" },
  });
  for (const data of malformedReplies) {
    await assert.rejects(getSlackConversationInfo(client, input), (error: unknown) => {
      assert(error instanceof NangoProxyFailureError);
      assert(isNangoProxyError(error));
      assert.equal(error.response.status, 200);
      assert.deepEqual(error.response.data, data);
      return true;
    });
  }
  await assert.rejects(getSlackConversationInfo(client, input), (error: unknown) => {
    const failure = error as { response?: { status?: number; data?: unknown } };
    assert.equal(failure.response?.status, 429);
    assert.deepEqual(failure.response?.data, { ok: false, error: "ratelimited" });
    return true;
  });
  const expectedRequest = {
    method: "GET", url: "/proxy/conversations.info?channel=CDEMO",
    connection: "demo-connection", provider: "slack-demo",
  };
  assert.deepEqual(requests, Array.from({ length: malformedReplies.length + 3 }, () => expectedRequest));
});
