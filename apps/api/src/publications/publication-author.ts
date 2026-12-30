import { API_KEY_HEADER } from "@crm/auth";
import type { PublicationActor } from "@crm/db";
import type { AuthedTrpcContext } from "../trpc/context.types";

export type Author = {
	userId: string;
	name: string;
	actor: PublicationActor;
};

const ASSISTANT_NAME = "Claude";

export function authorOf(ctx: AuthedTrpcContext): Author {
	const assisted = Boolean(ctx.req?.headers[API_KEY_HEADER]);

	return {
		userId: ctx.user.id,
		name: assisted
			? ASSISTANT_NAME
			: (ctx.user.name.trim().split(/\s+/)[0] ?? ctx.user.name),
		actor: assisted ? "ASSISTANT" : "PERSON",
	};
}
