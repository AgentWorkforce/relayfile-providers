import type { Nango } from "@nangohq/node";
import { z } from "zod";
import { NangoProxyError } from "./errors.js";

const slackConversationResponse = z.looseObject({
  ok: z.boolean().optional(),
  error: z.string().optional(),
  channel: z.looseObject({
    id: z.string().optional(),
    name: z.string().optional(),
    name_normalized: z.string().optional(),
    user: z.string().optional(),
    is_archived: z.boolean().optional(),
    is_channel: z.boolean().optional(),
    is_group: z.boolean().optional(),
    is_im: z.boolean().optional(),
    is_member: z.boolean().optional(),
    is_mpim: z.boolean().optional(),
  }).optional(),
});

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
  });
  const parsed = slackConversationResponse.safeParse(response.data);
  if (!parsed.success) {
    throw new NangoProxyError("Slack conversations.info returned an invalid response.", {
      code: "PROXY_FAILURE_ERROR",
      endpoint,
      status: response.status,
    });
  }
  return { status: response.status, data: parsed.data };
}
