import { setSystemTime } from "bun:test";

type Post = { id: string; text: string; at: string; account: string };
type Container = { status: string; fields: Record<string, string> };

export const PAGE_ID = "page-1";
export const INSTAGRAM_ID = "instagram-1";

export class FakeMeta {
	posts: Post[] = [];
	comments: { post: string; message: string }[] = [];
	containers = new Map<string, Container>();
	calls: string[] = [];
	publishFault: "none" | "lost-after" | "lost-before" | "rejected" = "none";
	commentFault = false;
	tokenFault = false;
	containerStatus = "FINISHED";
	videoStatus = "ready";
	delayMs = 0;
	stall: { on: string; ms: number } | null = null;
	private next = 1;
	private readonly server = Bun.serve({
		port: 0,
		fetch: (request) => this.handle(request),
	});

	get url(): string {
		return `http://127.0.0.1:${this.server.port}`;
	}

	reset(): void {
		this.posts = [];
		this.comments = [];
		this.containers.clear();
		this.calls = [];
		this.publishFault = "none";
		this.commentFault = false;
		this.tokenFault = false;
		this.containerStatus = "FINISHED";
		this.videoStatus = "ready";
		this.delayMs = 0;
		this.stall = null;
		setSystemTime();
	}

	stop(): void {
		setSystemTime();
		void this.server.stop(true);
	}

	private async handle(request: Request): Promise<Response> {
		const path = new URL(request.url).pathname;
		this.calls.push(`${request.method} ${path}`);
		if (this.delayMs) await Bun.sleep(this.delayMs);
		if (this.stall && path.endsWith(this.stall.on)) {
			setSystemTime(new Date(Date.now() + this.stall.ms));
		}
		if (this.tokenFault) return failure(190, "Invalid OAuth access token");
		const fields =
			request.method === "POST"
				? Object.fromEntries(new URLSearchParams(await request.text()))
				: {};
		return request.method === "POST"
			? this.write(path, fields)
			: this.read(path);
	}

	private write(path: string, fields: Record<string, string>): Response {
		const [, target = "", action = ""] = path.split("/");
		if (action === "comments") {
			if (this.commentFault) return failure(200, "Permissions error");
			this.comments.push({ post: target, message: fields.message ?? "" });
			return Response.json({ id: this.id("comment") });
		}
		if (action === "media") {
			const id = this.id("container");
			this.containers.set(id, { status: this.containerStatus, fields });
			return Response.json({ id });
		}
		if (this.publishFault === "rejected") {
			return failure(100, "Invalid parameter");
		}
		if (this.publishFault === "lost-before") return lost();

		const container = this.containers.get(fields.creation_id ?? "");
		if (container) container.status = "PUBLISHED";
		const id = this.id("post");
		this.posts.push({
			id,
			text:
				container?.fields.caption ??
				fields.caption ??
				fields.description ??
				fields.message ??
				"",
			at: new Date().toISOString(),
			account: target,
		});
		if (this.publishFault === "lost-after") return lost();
		return Response.json({ id });
	}

	private read(path: string): Response {
		const [, target = "", action = ""] = path.split("/");
		if (target === PAGE_ID && !action) {
			return Response.json({
				access_token: "page-token",
				instagram_business_account: { id: INSTAGRAM_ID },
			});
		}
		if (action) {
			const data = this.posts
				.filter((post) => post.account === target)
				.map((post) => ({
					id: post.id,
					message: post.text,
					caption: post.text,
					created_time: post.at,
					timestamp: post.at,
				}));
			return Response.json({ data });
		}
		const container = this.containers.get(target);
		if (container) return Response.json({ status_code: container.status });
		return Response.json({
			permalink: `https://www.instagram.com/p/${target}/`,
			permalink_url: `/workshift/posts/${target}`,
			status: { video_status: this.videoStatus },
		});
	}

	private id(kind: string): string {
		this.next += 1;
		return `${kind}-${this.next}`;
	}
}

function failure(code: number, message: string): Response {
	return Response.json({ error: { code, message } }, { status: 400 });
}

function lost(): Response {
	return new Response("<html>Bad gateway</html>", { status: 502 });
}
