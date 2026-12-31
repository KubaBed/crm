import { z } from "zod";
import { DELIVERY } from "./publication-delivery-config";

export type GraphFailure = "rejected" | "busy" | "unknown";

export class GraphError extends Error {
	constructor(
		readonly failure: GraphFailure,
		message: string,
	) {
		super(message);
		this.name = "GraphError";
	}
}

const BUSY_CODES = new Set([4, 17, 32, 613, 9007]);
const UNKNOWN_CODES = new Set([1, 2]);
const TOKEN_CODES = new Set([102, 190]);
const PERMISSION_CODES = new Set([10, 200, 283, 294]);

const errorBody = z.object({
	error: z.object({
		message: z.string().catch(""),
		code: z.number().catch(0),
		error_user_msg: z.string().optional().catch(undefined),
	}),
});

const created = z.object({ id: z.string(), post_id: z.string().optional() });
const container = z.object({
	status_code: z.enum([
		"EXPIRED",
		"ERROR",
		"FINISHED",
		"IN_PROGRESS",
		"PUBLISHED",
	]),
});
const pageBody = z.object({
	access_token: z.string().min(1),
	instagram_business_account: z.object({ id: z.string() }).optional(),
});
const permalinkBody = z.object({
	permalink: z.string().optional(),
	permalink_url: z.string().optional(),
});
const recentMedia = z.object({
	data: z.array(
		z.object({
			id: z.string(),
			caption: z.string().optional(),
			timestamp: z.string(),
			permalink: z.string().optional(),
		}),
	),
});
const recentPosts = z.object({
	data: z.array(
		z.object({
			id: z.string(),
			message: z.string().optional(),
			created_time: z.string(),
			permalink_url: z.string().optional(),
		}),
	),
});
const videoStatus = z.object({
	status: z.object({ video_status: z.string() }),
	permalink_url: z.string().optional(),
});

export type GraphPost = { id: string; permalink: string | null };
export type ContainerStatus = z.infer<typeof container>["status_code"];
export type GraphPage = {
	id: string;
	token: string;
	instagramId: string | null;
};
export type Fetch = (url: string, init: RequestInit) => Promise<Response>;
type Fields = Record<string, string>;
type Reel = {
	media_type: "REELS";
	video_url: string;
	caption: string;
	share_to_feed: "true";
};
export type ContainerFields =
	| { media_type: "STORIES"; video_url: string }
	| { media_type: "STORIES"; image_url: string }
	| { image_url: string; caption: string }
	| Reel
	| (Reel & { cover_url: string });

export class MetaGraph {
	constructor(
		private readonly token: string,
		private readonly url: string = DELIVERY.graph.url,
		private readonly send: Fetch = fetch,
	) {}

	async page(id: string): Promise<GraphPage> {
		const page = await this.get(
			`/${id}`,
			{ fields: "access_token,instagram_business_account" },
			pageBody,
		);
		return {
			id,
			token: page.access_token,
			instagramId: page.instagram_business_account?.id ?? null,
		};
	}

	async createContainer(
		accountId: string,
		fields: ContainerFields,
	): Promise<string> {
		return (await this.post(`/${accountId}/media`, fields, created)).id;
	}

	async containerStatus(id: string): Promise<ContainerStatus> {
		const body = await this.get(`/${id}`, { fields: "status_code" }, container);
		return body.status_code;
	}

	async publishContainer(accountId: string, id: string): Promise<string> {
		const fields = { creation_id: id };
		return (await this.post(`/${accountId}/media_publish`, fields, created)).id;
	}

	async instagramPosts(accountId: string, story: boolean) {
		const { data } = await this.get(
			`/${accountId}/${story ? "stories" : "media"}`,
			{
				fields: "id,caption,timestamp,permalink",
				limit: String(DELIVERY.graph.recentPosts),
			},
			recentMedia,
		);
		return data.map((post) => ({
			id: post.id,
			text: post.caption ?? "",
			at: Date.parse(post.timestamp),
			permalink: post.permalink ?? null,
		}));
	}

	async instagramLink(id: string): Promise<string | null> {
		const body = await this.get(
			`/${id}`,
			{ fields: "permalink" },
			permalinkBody,
		);
		return body.permalink ?? null;
	}

	async comment(postId: string, message: string): Promise<void> {
		await this.post(`/${postId}/comments`, { message }, created);
	}

	async publishPhoto(
		page: GraphPage,
		url: string,
		caption: string,
	): Promise<string> {
		const body = await this.post(
			`/${page.id}/photos`,
			{ url, caption, published: "true" },
			created,
			page.token,
		);
		return body.post_id ?? body.id;
	}

	async publishVideo(
		page: GraphPage,
		url: string,
		description: string,
	): Promise<string> {
		const fields = { file_url: url, description, published: "true" };
		return (await this.post(`/${page.id}/videos`, fields, created, page.token))
			.id;
	}

	async publishText(page: GraphPage, message: string): Promise<string> {
		return (
			await this.post(`/${page.id}/feed`, { message }, created, page.token)
		).id;
	}

	async pageLink(page: GraphPage, id: string): Promise<string | null> {
		const body = await this.get(
			`/${id}`,
			{ fields: "permalink_url" },
			permalinkBody,
			page.token,
		);
		return absolute(body.permalink_url);
	}

	async pagePosts(page: GraphPage) {
		const { data } = await this.get(
			`/${page.id}/published_posts`,
			{
				fields: "id,message,created_time,permalink_url",
				limit: String(DELIVERY.graph.recentPosts),
			},
			recentPosts,
			page.token,
		);
		return data.map((post) => ({
			id: post.id,
			text: post.message ?? "",
			at: Date.parse(post.created_time),
			permalink: absolute(post.permalink_url),
		}));
	}

	async videoState(page: GraphPage, id: string) {
		const body = await this.get(
			`/${id}`,
			{ fields: "status,permalink_url" },
			videoStatus,
			page.token,
		);
		return {
			state: body.status.video_status,
			permalink: absolute(body.permalink_url),
		};
	}

	private get<TBody>(
		path: string,
		fields: Fields,
		schema: z.ZodType<TBody>,
		token = this.token,
	): Promise<TBody> {
		const query = new URLSearchParams(fields).toString();
		return this.request(`${path}?${query}`, { method: "GET" }, schema, token);
	}

	private post<TBody>(
		path: string,
		fields: Fields,
		schema: z.ZodType<TBody>,
		token = this.token,
	): Promise<TBody> {
		return this.request(
			path,
			{ method: "POST", body: new URLSearchParams(fields) },
			schema,
			token,
		);
	}

	private async request<TBody>(
		path: string,
		init: RequestInit,
		schema: z.ZodType<TBody>,
		token: string,
	): Promise<TBody> {
		let status: number;
		let body: unknown;
		try {
			const response = await this.send(`${this.url}${path}`, {
				...init,
				headers: { authorization: `Bearer ${token}` },
				signal: AbortSignal.timeout(DELIVERY.graph.timeoutMs),
			});
			status = response.status;
			body = await response.json();
		} catch {
			throw new GraphError("unknown", "Meta nie odpowiedziała.");
		}

		const failed = errorBody.safeParse(body);
		if (failed.success) throw describe(failed.data.error, status);
		const parsed = schema.safeParse(body);
		if (status >= 400 || !parsed.success) {
			throw new GraphError("unknown", "Planner nie rozpoznał odpowiedzi Mety.");
		}
		return parsed.data;
	}
}

function describe(
	error: z.infer<typeof errorBody>["error"],
	status: number,
): GraphError {
	if (TOKEN_CODES.has(error.code)) {
		return new GraphError(
			"rejected",
			"Klucz do Mety wygasł albo jest nieważny. Poproś Claude w sesji o instrukcję, jak utworzyć nowy.",
		);
	}
	if (PERMISSION_CODES.has(error.code)) {
		return new GraphError(
			"rejected",
			"Klucz do Mety nie pozwala publikować na tym profilu. Poproś Claude w sesji o pomoc.",
		);
	}
	if (BUSY_CODES.has(error.code)) {
		return new GraphError("busy", "Meta chwilowo nie przyjmuje postów.");
	}
	const detail = error.error_user_msg ?? error.message;
	if (UNKNOWN_CODES.has(error.code) || status >= 500) {
		return new GraphError("unknown", "Meta zgłosiła chwilowy błąd.");
	}
	return new GraphError(
		"rejected",
		detail
			? `Meta odrzuciła post i podała powód: „${detail}”.`
			: "Meta odrzuciła post.",
	);
}

function absolute(link: string | undefined): string | null {
	return link ? new URL(link, "https://www.facebook.com").toString() : null;
}
