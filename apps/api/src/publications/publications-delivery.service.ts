import { apiUrl } from "@crm/auth";
import type { Db, Prisma } from "@crm/db";
import { safeFetch } from "@crm/db/safe-fetch";
import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { EnvironmentVariables } from "../config/env.validation";
import { InjectDatabase } from "../database/database.constants";
import {
	type ContainerFields,
	GraphError,
	type GraphPage,
	MetaGraph,
} from "./meta-graph";
import {
	ACTIVE_STATES,
	BUSY_STATES,
	facebookText,
	LATE_MESSAGE,
	lateBefore,
	linkLine,
	UNCERTAIN_MESSAGE,
} from "./publication-delivery";
import { DELIVERY, DELIVERY_AUTHOR } from "./publication-delivery-config";

const include = {
	publication: { include: { image: { select: { mediaType: true } } } },
} satisfies Prisma.PublicationDeliveryInclude;

type Row = Prisma.PublicationDeliveryGetPayload<{ include: typeof include }>;
type Patch = Prisma.PublicationDeliveryUncheckedUpdateInput;
type Post = { id: string; permalink: string | null };
type Channel = { graph: MetaGraph; page: GraphPage; deadline: number };
export type FileKind = "image" | "video";
export type DeliveryRun = { sent: number; failed: number; waiting: number };

@Injectable()
export class PublicationsDeliveryService {
	private readonly logger = new Logger(PublicationsDeliveryService.name);
	private readonly pageId: string | undefined;
	private readonly graph: MetaGraph | null;

	constructor(
		@InjectDatabase() private readonly db: Db,
		config: ConfigService<EnvironmentVariables, true>,
	) {
		this.pageId = config.get("META_PAGE_ID", { infer: true });
		const token = config.get("META_ACCESS_TOKEN", { infer: true });
		this.graph =
			this.pageId && token
				? new MetaGraph(
						token,
						config.get("META_GRAPH_URL", { infer: true }) || undefined,
					)
				: null;
	}

	get enabled(): boolean {
		return this.graph !== null;
	}

	async run(): Promise<DeliveryRun> {
		const result: DeliveryRun = { sent: 0, failed: 0, waiting: 0 };
		if (!this.graph || !this.pageId) return result;

		const deadline = Date.now() + DELIVERY.run.budgetMs;
		result.failed += await this.giveUpOnLate();
		const ids = await this.candidates();
		let page: GraphPage | null = null;

		for (const id of ids) {
			if (Date.now() > deadline) break;
			const row = await this.claim(id);
			if (!row) continue;
			try {
				page ??= await this.graph.page(this.pageId);
				await this.advance(row, { graph: this.graph, page, deadline });
			} catch (cause) {
				await this.stumble(row, cause);
			}
			const after = await this.db.publicationDelivery.findUnique({
				where: { id },
				select: { state: true },
			});
			if (after?.state === "SENT") result.sent += 1;
			else if (after?.state === "FAILED") result.failed += 1;
			else result.waiting += 1;
		}
		return result;
	}

	async file(token: string, kind: FileKind) {
		const row = await this.db.publicationDelivery.findUnique({
			where: { fileToken: token },
			select: {
				state: true,
				publication: { select: { image: true, videoFile: true } },
			},
		});
		const file =
			kind === "video" ? row?.publication.videoFile : row?.publication.image;
		if (!row || !file || !ACTIVE_STATES.includes(row.state)) {
			throw new NotFoundException();
		}
		return file;
	}

	private async candidates(): Promise<string[]> {
		const now = Date.now();
		const rows = await this.db.publicationDelivery.findMany({
			where: {
				AND: [
					{ OR: [{ leaseUntil: null }, { leaseUntil: { lt: new Date(now) } }] },
					{
						OR: [
							{ nextAttemptAt: null },
							{ nextAttemptAt: { lte: new Date(now) } },
						],
					},
					{
						OR: [
							{ state: { in: [...BUSY_STATES] } },
							{
								state: { in: ["WAITING", "PREPARING", "READY"] },
								publication: {
									status: "APPROVED",
									archivedAt: null,
									plannedAt: {
										gte: lateBefore(now),
										lte: new Date(now + DELIVERY.window.prepareAheadMs),
									},
								},
							},
						],
					},
				],
			},
			select: { id: true },
			orderBy: { publication: { plannedAt: "asc" } },
			take: DELIVERY.run.batch,
		});
		return rows.map((row) => row.id);
	}

	private async claim(id: string): Promise<Row | null> {
		const now = new Date();
		const { count } = await this.db.publicationDelivery.updateMany({
			where: { id, OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }] },
			data: { leaseUntil: new Date(now.getTime() + DELIVERY.run.leaseMs) },
		});
		if (!count) return null;
		return this.db.publicationDelivery.findUnique({ where: { id }, include });
	}

	private async advance(row: Row, channel: Channel): Promise<void> {
		if (outOfTime(channel)) return this.save(row, {});
		switch (row.state) {
			case "WAITING":
				return this.prepare(row, channel);
			case "PREPARING":
				return this.checkContainer(row, channel);
			case "READY":
				return this.dispatch(row, channel);
			case "SENDING":
				return this.lookUp(row, channel);
			case "CONFIRMING":
				return this.confirm(row, channel);
			default:
				return this.save(row, {});
		}
	}

	private async prepare(row: Row, channel: Channel): Promise<void> {
		const { link } = row.publication;
		if (link && !(await linkWorks(link))) {
			return this.wait(row, {
				error: "Strona z linku nie działa.",
			});
		}
		if (row.publication.channel === "FACEBOOK") {
			await this.save(row, { state: "READY", error: null });
			return this.continueIfDue(row, channel);
		}
		if (outOfTime(channel)) return this.save(row, {});

		const accountId = instagramOf(channel.page);
		const containerId = await channel.graph.createContainer(
			accountId,
			this.containerFields(row),
		);
		await this.save(row, { state: "PREPARING", containerId, error: null });
		if (!row.publication.videoId) {
			await this.checkContainer({ ...row, containerId }, channel);
		}
	}

	private containerFields(row: Row): ContainerFields {
		const { publication } = row;
		const image = this.fileUrl(row, "image");
		if (publication.channel === "STORY") {
			return publication.videoId
				? { media_type: "STORIES", video_url: this.fileUrl(row, "video") }
				: { media_type: "STORIES", image_url: image };
		}
		if (!publication.videoId) {
			return { image_url: image, caption: publication.text };
		}
		const reel = {
			media_type: "REELS",
			video_url: this.fileUrl(row, "video"),
			caption: publication.text,
			share_to_feed: "true",
		} as const;
		return publication.imageId ? { ...reel, cover_url: image } : reel;
	}

	private async checkContainer(row: Row, channel: Channel): Promise<void> {
		if (!row.containerId) return this.save(row, { state: "WAITING" });
		if (outOfTime(channel)) return this.save(row, {});
		const status = await channel.graph.containerStatus(row.containerId);
		if (status === "FINISHED") {
			await this.save(row, { state: "READY", error: null });
			return this.continueIfDue(row, channel);
		}
		if (status === "IN_PROGRESS") return this.wait(row, {});
		if (status === "PUBLISHED") return this.lookUp(row, channel);
		return this.tryLater(row, "Instagram nie przetworzył pliku.", {
			state: "WAITING",
			containerId: null,
		});
	}

	private async continueIfDue(row: Row, channel: Channel): Promise<void> {
		const { plannedAt } = row.publication;
		if (plannedAt && plannedAt.getTime() <= Date.now()) {
			await this.dispatch(row, channel);
		}
	}

	private async dispatch(row: Row, channel: Channel): Promise<void> {
		if (outOfTime(channel)) return this.save(row, {});
		const startedAt = new Date();
		const cleared = await this.db.$transaction(async (tx) => {
			await tx.$queryRaw`SELECT id FROM "publication" WHERE id = ${row.publicationId} FOR UPDATE`;
			const { count } = await tx.publicationDelivery.updateMany({
				where: {
					id: row.id,
					state: "READY",
					revision: row.revision,
					fileToken: row.fileToken,
					publication: {
						status: "APPROVED",
						archivedAt: null,
						revision: row.revision,
						approvedRevision: row.revision,
						plannedAt: { lte: startedAt, gte: lateBefore() },
					},
				},
				data: { state: "SENDING", startedAt, attempts: { increment: 1 } },
			});
			return count === 1;
		});
		if (!cleared) return this.save(row, {});

		const sending = { ...row, startedAt, attempts: row.attempts + 1 };
		try {
			await this.publish(sending, channel);
		} catch (cause) {
			if (!(cause instanceof GraphError)) throw cause;
			if (cause.failure === "unknown") {
				return this.save(row, {
					attempts: 0,
					nextAttemptAt: soon(),
					error: "Sprawdzamy, czy post wyszedł.",
				});
			}
			if (cause.failure === "busy") {
				return this.tryLater(sending, cause.message, { state: "READY" });
			}
			await this.fail(row, cause.message);
		}
	}

	private async publish(row: Row, channel: Channel): Promise<void> {
		const { graph, page } = channel;
		const { publication } = row;

		if (publication.channel !== "FACEBOOK") {
			if (!row.containerId)
				throw new GraphError("busy", "Instagram nie dostał pliku.");
			const id = await graph.publishContainer(
				instagramOf(page),
				row.containerId,
			);
			return this.finish(row, { id, permalink: null }, channel);
		}

		const text = facebookText(publication.text, publication.link);
		if (publication.videoId) {
			const postId = await graph.publishVideo(
				page,
				this.fileUrl(row, "video"),
				text,
			);
			return this.wait(row, { state: "CONFIRMING", postId, error: null });
		}
		const id = publication.imageId
			? await graph.publishPhoto(page, this.fileUrl(row, "image"), text)
			: await graph.publishText(page, text);
		return this.finish(row, { id, permalink: null }, channel);
	}

	private async lookUp(row: Row, channel: Channel): Promise<void> {
		const { graph, page } = channel;
		const { publication } = row;
		const instagram = publication.channel !== "FACEBOOK";
		if (outOfTime(channel)) return this.save(row, {});

		if (instagram && row.containerId) {
			const status = await graph.containerStatus(row.containerId);
			if (status === "FINISHED") {
				return this.save(row, {
					state: "READY",
					nextAttemptAt: soon(),
					error: null,
				});
			}
			if (status === "ERROR" || status === "EXPIRED") {
				return this.tryLater(row, "Instagram nie przetworzył pliku.", {
					state: "WAITING",
					containerId: null,
				});
			}
		}

		if (outOfTime(channel)) return this.save(row, {});
		const story = publication.channel === "STORY";
		const text = instagram
			? publication.text
			: facebookText(publication.text, publication.link);
		const posts = instagram
			? await graph.instagramPosts(instagramOf(page), story)
			: await graph.pagePosts(page);
		const since = (row.startedAt?.getTime() ?? 0) - DELIVERY.graph.clockSkewMs;
		const found = posts.find(
			(post) => post.at >= since && (story || sameText(post.text, text)),
		);
		if (found) return this.finish(row, found, channel);
		if (row.attempts + 1 >= DELIVERY.retry.lookups) {
			return this.fail(row, UNCERTAIN_MESSAGE, true);
		}
		return this.wait(row, { attempts: { increment: 1 } });
	}

	private async confirm(row: Row, channel: Channel): Promise<void> {
		if (!row.postId) return this.fail(row, UNCERTAIN_MESSAGE, true);
		const { state, permalink } = await channel.graph.videoState(
			channel.page,
			row.postId,
		);
		if (state === "ready") {
			return this.finish(row, { id: row.postId, permalink }, channel);
		}
		if (state === "error" || state === "expired") {
			return this.fail(row, "Facebook nie przetworzył wideo.");
		}
		const age = Date.now() - (row.startedAt?.getTime() ?? 0);
		if (age > DELIVERY.confirm.giveUpAfterMs) {
			return this.fail(row, UNCERTAIN_MESSAGE, true);
		}
		return this.wait(row, {});
	}

	private async finish(row: Row, post: Post, channel: Channel): Promise<void> {
		const { publication } = row;
		await this.db.$transaction([
			this.db.publicationDelivery.update({
				where: { id: row.id },
				data: {
					state: "SENT",
					postId: post.id,
					permalink: post.permalink,
					sentAt: new Date(),
					leaseUntil: null,
					nextAttemptAt: null,
					error: null,
					uncertain: false,
				},
			}),
			this.db.publication.update({
				where: { id: publication.id },
				data: {
					status: "PUBLISHED",
					externalId: post.id,
					events: { create: eventOf("DELIVERED") },
				},
			}),
		]);

		const { graph, page } = channel;
		const line = linkLine(
			publication.channel,
			publication.link,
			publication.text,
		);
		if (publication.channel === "INSTAGRAM" && line) {
			const commented = outOfTime(channel)
				? false
				: await graph.comment(post.id, line).then(
						() => true,
						() => false,
					);
			if (!commented) {
				await this.db.publicationDelivery.update({
					where: { id: row.id },
					data: {
						note: "Post wyszedł, ale nie udało się potwierdzić komentarza z linkiem. Sprawdź na Instagramie i jeżeli go nie ma, dodaj ten komentarz ręcznie.",
					},
				});
			}
		}
		if (post.permalink || outOfTime(channel)) return;
		const permalink = await (publication.channel === "FACEBOOK"
			? graph.pageLink(page, post.id)
			: graph.instagramLink(post.id)
		).catch(() => null);
		if (permalink) {
			await this.db.publicationDelivery.update({
				where: { id: row.id },
				data: { permalink },
			});
		}
	}

	private async stumble(row: Row, cause: unknown): Promise<void> {
		const current = await this.db.publicationDelivery.findUnique({
			where: { id: row.id },
		});
		if (!current || current.fileToken !== row.fileToken) return;
		if (current.state === "SENT" || current.state === "FAILED") return;
		if (!(cause instanceof GraphError)) {
			this.logger.error({ message: "Publication delivery failed.", cause });
		}
		const message =
			cause instanceof GraphError
				? cause.message
				: "W plannerze wystąpił błąd. Poproś Claude w sesji o sprawdzenie.";
		if (BUSY_STATES.includes(current.state)) {
			const age = Date.now() - (current.startedAt?.getTime() ?? 0);
			if (age > DELIVERY.confirm.giveUpAfterMs) {
				return this.fail(row, UNCERTAIN_MESSAGE, true);
			}
			return this.wait(row, {});
		}
		if (cause instanceof GraphError && cause.failure === "rejected") {
			return this.fail(row, message);
		}
		return this.wait(row, { error: message });
	}

	private async giveUpOnLate(): Promise<number> {
		const late = await this.db.publicationDelivery.findMany({
			where: {
				state: { in: ["WAITING", "PREPARING", "READY"] },
				publication: { status: "APPROVED", plannedAt: { lt: lateBefore() } },
			},
			include,
		});
		for (const row of late) await this.fail(row, row.error ?? LATE_MESSAGE);
		return late.length;
	}

	private async tryLater(
		row: Row,
		message: string,
		patch: Patch,
	): Promise<void> {
		if (row.attempts >= DELIVERY.retry.attempts) return this.fail(row, message);
		await this.wait(row, {
			...patch,
			attempts: patch.state === "WAITING" ? { increment: 1 } : undefined,
			error: message,
		});
	}

	private async wait(row: Row, patch: Patch): Promise<void> {
		await this.save(row, { ...patch, nextAttemptAt: soon() });
	}

	private async save(row: Row, patch: Patch): Promise<void> {
		await this.db.publicationDelivery.updateMany({
			where: { id: row.id, fileToken: row.fileToken },
			data: { leaseUntil: null, ...patch },
		});
	}

	private async fail(
		row: Row,
		error: string,
		uncertain = false,
	): Promise<void> {
		await this.db.$transaction(async (tx) => {
			const { count } = await tx.publicationDelivery.updateMany({
				where: {
					id: row.id,
					fileToken: row.fileToken,
					state: { in: [...ACTIVE_STATES] },
				},
				data: {
					state: "FAILED",
					error,
					uncertain: uncertain || undefined,
					leaseUntil: null,
					nextAttemptAt: null,
				},
			});
			if (!count) return;
			await tx.publicationEvent.create({
				data: {
					...eventOf("DELIVERY_FAILED"),
					publicationId: row.publicationId,
				},
			});
		});
	}

	private fileUrl(row: Row, kind: FileKind): string {
		return `${apiUrl}/api/publications/files/${row.fileToken}/${kind}`;
	}
}

function eventOf(kind: "DELIVERED" | "DELIVERY_FAILED") {
	return { kind, actor: "ASSISTANT", authorName: DELIVERY_AUTHOR } as const;
}

function outOfTime(channel: Channel): boolean {
	return Date.now() > channel.deadline;
}

function soon(): Date {
	return new Date(Date.now() + DELIVERY.retry.delayMs - 5000);
}

function sameText(left: string, right: string): boolean {
	const flat = (text: string) => text.replace(/\s+/g, " ").trim();
	return flat(left) === flat(right);
}

function instagramOf(page: GraphPage): string {
	if (page.instagramId) return page.instagramId;
	throw new GraphError(
		"rejected",
		"Strona na Facebooku nie ma podłączonego konta na Instagramie. Poproś Claude w sesji o pomoc.",
	);
}

async function linkWorks(link: string): Promise<boolean> {
	const result = await safeFetch(link, { timeoutMs: DELIVERY.linkTimeoutMs });
	if (!result) return false;
	await result.response.body?.cancel();
	const { status } = result.response;
	return status !== 404 && status !== 410 && status < 500;
}
