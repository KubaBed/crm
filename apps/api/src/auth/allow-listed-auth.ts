import type { auth as crmAuth } from "@crm/auth";
import { allowedSession } from "@crm/auth/workspace";

type Auth = typeof crmAuth;
type GetSession = Auth["api"]["getSession"];

export function withSignInAllowList(auth: Auth): Auth {
	const getSession = (async (...args: Parameters<GetSession>) =>
		allowedSession(await auth.api.getSession(...args))) as GetSession;

	return { ...auth, api: { ...auth.api, getSession } };
}
