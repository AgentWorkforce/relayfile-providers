import type { Nango } from "@nangohq/node";
import { z } from "zod";
import { NangoProxyFailureError } from "./errors.js";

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
    throw new NangoProxyFailureError({
      status: response.status,
      headers: {},
      data: response.data,
    }, {
      endpoint,
      cause: new Error("Slack conversations.info returned an invalid response."),
    });
  }
  return { status: response.status, data: parsed.data };
}
