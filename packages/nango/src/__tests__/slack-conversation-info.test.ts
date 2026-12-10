import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { Nango } from "@nangohq/node";
import {
  getSlackConversationInfo,
  isNangoProxyError,
  NangoProxyFailureError,
  NangoProxyTransportError,
} from "../index.js";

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
  const responses: Array<{ status: number; data: unknown; headers?: Record<string, string> }> = [
    { status: 200, data: { ok: true, channel: { id: "CDEMO", name: "pilot", is_channel: true, is_member: true } } },
    { status: 200, data: { ok: false, error: "missing_scope" } },
    ...malformedReplies.map((data) => ({ status: 200, data })),
    { status: 429, data: { ok: false, error: "ratelimited" }, headers: { "retry-after": "15" } },
  ];
  const server = createServer((request, response) => {
    requests.push({
      method: request.method,
      url: request.url,
      connection: request.headers["connection-id"],
      provider: request.headers["provider-config-key"],
    });
    const fixture = responses.shift();
    if (!fixture) {
      request.socket.destroy();
      return;
    }
    response.writeHead(fixture.status, { "content-type": "application/json", ...fixture.headers });
    response.end(JSON.stringify(fixture.data));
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
    assert(error instanceof NangoProxyFailureError);
    assert(isNangoProxyError(error));
    assert.equal(error.response.status, 429);
    assert.equal(error.response.headers["retry-after"], "15");
    assert.deepEqual(error.response.data, { ok: false, error: "ratelimited" });
    return true;
  });
  await assert.rejects(getSlackConversationInfo(client, input), (error: unknown) => {
    assert(error instanceof NangoProxyTransportError);
    assert(isNangoProxyError(error));
    assert(error.cause instanceof Error);
    assert.equal(error.cause.message, "Nango proxy connection was reset.");
    assert.equal(Reflect.get(error.cause, "code"), "ECONNRESET");
    return true;
  });
  const expectedRequest = {
    method: "GET", url: "/proxy/conversations.info?channel=CDEMO",
    connection: "demo-connection", provider: "slack-demo",
  };
  assert.deepEqual(requests, Array.from({ length: malformedReplies.length + 4 }, () => expectedRequest));
});

test("transport diagnostics keep approved codes without retaining SDK error details", async () => {
  const connectionInput = { connectionId: "demo-connection", providerConfigKey: "slack-demo", channelId: "CDEMO" };
  const rawCause = Object.assign(new Error("synthetic cause containing private details"), { code: "ENOTFOUND" });
  const rawError = Object.assign(new Error("synthetic SDK failure containing private details", { cause: rawCause }), {
    code: "ERR_NETWORK",
    config: { headers: { authorization: "synthetic-key" } },
  });

  await assert.rejects(getSlackConversationInfo({
    proxy: async () => { throw rawError; },
  }, connectionInput), (error: unknown) => {
    assert(error instanceof NangoProxyTransportError);
    assert(error.cause instanceof Error);
    assert.equal(error.cause.message, "Nango proxy hostname could not be resolved.");
    assert.deepEqual(Object.keys(error.cause), ["code"]);
    assert.equal(Reflect.get(error.cause, "code"), "ENOTFOUND");
    assert.equal(error.cause.cause, undefined);
    return true;
  });

  await assert.rejects(getSlackConversationInfo({
    proxy: async () => { throw Object.assign(new Error("unknown failure"), { code: "unknown" }); },
  }, connectionInput), (error: unknown) => {
    assert(error instanceof NangoProxyTransportError);
    assert.equal(error.cause, undefined);
    return true;
  });
});
