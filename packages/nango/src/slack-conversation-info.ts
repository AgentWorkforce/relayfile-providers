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
    if (!failure.success) throw new NangoProxyTransportError(endpoint, undefined);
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
