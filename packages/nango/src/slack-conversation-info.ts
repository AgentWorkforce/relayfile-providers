import type { Nango } from "@nangohq/node";
import { z } from "zod";
import { NangoProxyFailureError, NangoProxyTransportError } from "./errors.js";

const slackConversation = z.looseObject({
  id: z.string().min(1),
  name: z.string().optional(),
  name_normalized: z.string().optional(),
  user: z.string().optional(),
  is_archived: z.boolean().optional(),
  is_channel: z.boolean().optional(),
  is_group: z.boolean().optional(),
  is_im: z.boolean().optional(),
  is_member: z.boolean().optional(),
  is_mpim: z.boolean().optional(),
});

const slackConversationResponse = z.discriminatedUnion("ok", [
  z.looseObject({ ok: z.literal(true), channel: slackConversation }),
  z.looseObject({ ok: z.literal(false), error: z.string().min(1) }),
]);

const sdkHttpFailure = z.object({
  response: z.object({ status: z.number(), headers: z.unknown(), data: z.unknown() }),
});

const sdkTransportFailure = z.object({
  code: z.unknown().optional(),
  cause: z.unknown().optional(),
});

const transportMessages = new Map([
  ["ENOTFOUND", "Nango proxy hostname could not be resolved."],
  ["EAI_AGAIN", "Nango proxy DNS lookup was temporarily unavailable."],
  ["ECONNREFUSED", "Nango proxy connection was refused."],
  ["ECONNRESET", "Nango proxy connection was reset."],
  ["ECONNABORTED", "Nango proxy request timed out."],
  ["ETIMEDOUT", "Nango proxy request timed out."],
  ["ERR_CANCELED", "Nango proxy request was cancelled."],
]);

function safeTransportCause(error: unknown) {
  const parsed = sdkTransportFailure.safeParse(error);
  if (!parsed.success) return undefined;
  const cause = sdkTransportFailure.safeParse(parsed.data.cause);
  for (const code of [cause.success ? cause.data.code : undefined, parsed.data.code]) {
    if (typeof code !== "string") continue;
    const message = transportMessages.get(code);
    if (message) return Object.assign(new Error(message), { code });
  }
  return undefined;
}

function responseHeaders(headers: unknown): Record<string, string> {
  if (!headers || typeof headers !== "object") return {};
  const entries: [string, string][] = [];
  for (const [name, value] of Object.entries(headers)) {
    if (typeof value === "string" || typeof value === "number") {
      entries.push([name, String(value)]);
    }
  }
  return Object.fromEntries(entries);
}

export type SlackConversationInfoInput = {
  connectionId: string;
  providerConfigKey: string;
  channelId: string;
};

export type SlackConversationInfoResponse = z.infer<typeof slackConversationResponse>;

/** Read one Slack conversation using the authorized Nango SDK connection. */
export async function getSlackConversationInfo(
  client: Pick<Nango, "proxy">,
  input: SlackConversationInfoInput,
): Promise<{ status: number; data: SlackConversationInfoResponse }> {
  const endpoint = "/conversations.info";
  const response = await client.proxy<unknown>({
    method: "GET",
    endpoint,
    connectionId: input.connectionId,
    providerConfigKey: input.providerConfigKey,
    params: { channel: input.channelId },
  }).catch((error: unknown) => {
    const failure = sdkHttpFailure.safeParse(error);
    if (!failure.success) throw new NangoProxyTransportError(endpoint, safeTransportCause(error));
    const { status, headers, data } = failure.data.response;
    throw new NangoProxyFailureError({
      status, headers: responseHeaders(headers), data,
    }, { endpoint });
  });
  const parsed = slackConversationResponse.safeParse(response.data);
  if (!parsed.success) {
    throw new NangoProxyFailureError({
      status: response.status,
      headers: responseHeaders(response.headers),
      data: response.data,
    }, {
      endpoint,
      cause: new Error("Slack conversations.info returned an invalid response."),
    });
  }
  return { status: response.status, data: parsed.data };
}
