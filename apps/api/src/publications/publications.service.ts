import { createHash } from "node:crypto";
import { canApprovePublications, workspaceRoleOf } from "@crm/auth";
import {
	type Db,
	Prisma,
	type PublicationEventKind,
	type PublicationStatus,
} from "@crm/db";
import {
	BadRequestException,
	ConflictException,
	ForbiddenException,
	Injectable,
	NotFoundException,
} from "@nestjs/common";
import { InjectDatabase } from "../database/database.constants";
import type { Author } from "./publication-author";
import { addDays, fromZoned, mondayOf, toZoned } from "./publication-days";
import {
	BUSY_STATES,
	freshDelivery,
	heldDelivery,
	isDelivered,
	LATE_MESSAGE,
	lateBefore,
	linkLine,
} from "./publication-delivery";
import { DELIVERY, MEDIA } from "./publication-delivery-config";
import {
	type AddChannelsInput,
	type ApproveInput,
	type Board,
	type BoardInput,
	type CommentInput,
	type CreateDraftInput,
	type DeliveryView,
	type PlanInput,
	type PublicationCard,
	type PublicationDetail,
	type Rhythm,
	type Topic,
	type UpdateInput,
	type UploadImageInput,
} from "./publications.contracts";
import { PublicationsDeliveryService } from "./publications-delivery.service";

const DEFAULT_TIME = "10:00";
const RHYTHM_WEEKS_BACK = 24;
const RHYTHM_WEEKS_AHEAD = 4;
const OPEN_STATUSES: PublicationStatus[] = ["IDEA", "DRAFT", "REVIEW"];

const cardInclude = {
	topic: { select: { title: true } },
	delivery: true,
	_count: { select: { comments: { where: { resolvedAt: null } } } },
} satisfies Prisma.PublicationInclude;

const detailInclude = {
	...cardInclude,
	image: { select: { mediaType: true } },
	comments: { orderBy: { createdAt: "asc" } },
	events: { orderBy: { createdAt: "asc" } },
} satisfies Prisma.PublicationInclude;

type CardRow = Prisma.PublicationGetPayload<{ include: typeof cardInclude }>;
type DetailRow = Prisma.PublicationGetPayload<{
	include: typeof detailInclude;
}>;
const rowInclude = {
	delivery: true,
	image: { select: { mediaType: true } },
} satisfies Prisma.PublicationInclude;

type PublicationRow = Prisma.PublicationGetPayload<{
	include: typeof rowInclude;
}>;
type DeliveryRow = NonNullable<PublicationRow["delivery"]>;

const CAPTION_LIMIT = DELIVERY.captionLimit.toLocaleString("pl-PL", {
	useGrouping: "always",
});

const failedWhere = (): Prisma.PublicationWhereInput => ({
	archivedAt: null,
	status: "APPROVED",
	OR: [
		{ delivery: { is: { state: "FAILED" } } },
		{
			plannedAt: { lt: lateBefore() },
			delivery: { is: { state: { in: ["WAITING", "PREPARING", "READY"] } } },
		},
	],
});

@Injectable()
export class PublicationsService {
	constructor(
		@InjectDatabase() private readonly db: Db,
		private readonly delivery: PublicationsDeliveryService,
	) {}

	async board({ from, to }: BoardInput): Promise<Board> {
		const [planned, queue, synced] = await Promise.all([
			this.db.publication.findMany({
				where: {
					archivedAt: null,
					status: { not: "EXPIRED" },
					plannedAt: {
						gte: fromZoned(from, "00:00"),
						lt: fromZoned(addDays(to, 1), "00:00"),
					},
				},
				include: cardInclude,
				orderBy: [{ plannedAt: "asc" }, { topicId: "asc" }, { channel: "asc" }],
			}),
			this.db.publication.findMany({
				where: {
					archivedAt: null,
					OR: [
						{ status: { in: ["REVIEW", "EXPIRED"] } },
						{
							plannedAt: null,
							status: { in: ["IDEA", "DRAFT", "APPROVED"] },
						},
						failedWhere(),
					],
				},
				include: cardInclude,
				orderBy: [
					{ plannedAt: { sort: "asc", nulls: "last" } },
					{ topicId: "asc" },
					{ channel: "asc" },
				],
			}),
			this.db.publication.aggregate({ _max: { syncedAt: true } }),
		]);

		const publishes = this.delivery.enabled;
		return {
			today: today(),
			syncedAt: synced._max.syncedAt?.toISOString() ?? null,
			publishes,
			planned: planned.map((row) => serializeCard(row, publishes)),
			queue: queue.map((row) => serializeCard(row, publishes)),
		};
	}

	async reviewCount(): Promise<{ count: number; failed: number }> {
		const [rows, failed] = await Promise.all([
			this.db.publication.findMany({
				where: { archivedAt: null, status: "REVIEW" },
				select: { topicId: true, plannedAt: true, channel: true },
			}),
			this.db.publication.count({ where: failedWhere() }),
		]);
		const decisions = new Set(
			rows.map((row) =>
				[
					row.topicId,
					row.plannedAt?.getTime() ?? "",
					["BLOG", "LINKEDIN"].includes(row.channel) ? row.channel : "",
				].join(":"),
			),
		);

		return { count: decisions.size, failed };
	}

	async rhythm(): Promise<Rhythm> {
		const now = today();
		const first = addDays(mondayOf(now), -7 * RHYTHM_WEEKS_BACK);
		const last = addDays(mondayOf(now), 7 * RHYTHM_WEEKS_AHEAD + 6);
		const [rows, posts] = await Promise.all([
			this.db.publication.findMany({
				where: {
					archivedAt: null,
					status: { not: "EXPIRED" },
					plannedAt: {
						gte: fromZoned(first, "00:00"),
						lt: fromZoned(addDays(last, 1), "00:00"),
					},
				},
				select: { channel: true, status: true, plannedAt: true },
			}),
			this.db.publication.findMany({
				where: { archivedAt: null, status: { not: "EXPIRED" } },
				select: {
					topicId: true,
					channel: true,
					status: true,
					link: true,
					plannedAt: true,
					topic: { select: { title: true } },
				},
				orderBy: { plannedAt: "desc" },
			}),
		]);

		const channels = [
			"BLOG",
			"FACEBOOK",
			"INSTAGRAM",
			"STORY",
			"LINKEDIN",
		] as const;
		const weeks = Array.from(
			{ length: RHYTHM_WEEKS_BACK + RHYTHM_WEEKS_AHEAD + 1 },
			(_, index) => {
				const start = addDays(first, index * 7);
				const inWeek = rows.filter(
					(row) =>
						row.plannedAt && mondayOf(toZoned(row.plannedAt).day) === start,
				);
				return {
					start,
					cells: channels.map((channel) => {
						const own = inWeek.filter((row) => row.channel === channel);
						const published = own.filter(
							(row) => row.status === "PUBLISHED",
						).length;
						return { channel, published, planned: own.length - published };
					}),
				};
			},
		);

		const promotedTopics = new Set<string>();
		const promotedPaths = new Set<string>();
		for (const post of posts) {
			if (post.channel === "BLOG") continue;
			promotedTopics.add(post.topicId);
			if (post.link) promotedPaths.add(pathOf(post.link));
		}

		return {
			today: now,
			weeks,
			withoutPost: posts.flatMap((post) =>
				post.channel === "BLOG" &&
				post.status === "PUBLISHED" &&
				post.plannedAt &&
				!promotedTopics.has(post.topicId) &&
				!(post.link && promotedPaths.has(pathOf(post.link)))
					? [
							{
								topicId: post.topicId,
								title: post.topic.title,
								day: toZoned(post.plannedAt).day,
							},
						]
					: [],
			),
		};
	}

	async topic(id: string, author: Author): Promise<Topic> {
		const topic = await this.db.publicationTopic.findUnique({
			where: { id },
			include: {
				publications: {
					where: { archivedAt: null },
					include: detailInclude,
					orderBy: { channel: "asc" },
				},
			},
		});
		if (!topic) throw new NotFoundException("Nie ma takiego tematu.");

		return {
			id: topic.id,
			slug: topic.slug,
			title: topic.title,
			today: today(),
			canApprove: await this.mayApprove(author),
			publishes: this.delivery.enabled,
			publications: topic.publications.map((row) => ({
				...serializeDetail(row, this.delivery.enabled),
				gaps: this.gapsOf(row),
			})),
		};
	}

	async createDraft(
		input: CreateDraftInput,
		author: Author,
	): Promise<{ topicId: string }> {
		if (input.day) requireFuture(input.day);

		const topic = await this.db.publicationTopic.create({
			data: {
				slug: `szkic-${crypto.randomUUID()}`,
				title: input.title,
				publications: {
					create: [...new Set(input.channels)].map((channel) => ({
						channel,
						plannedAt: input.day
							? plannedMoment(channel, input.day, input.time)
							: null,
						events: { create: eventOf("CREATED", author) },
						comments: input.brief
							? { create: commentOf(author, input.brief) }
							: undefined,
					})),
				},
			},
			select: { id: true },
		});

		return { topicId: topic.id };
	}

	async addChannels(
		{ topicId, channels }: AddChannelsInput,
		author: Author,
	): Promise<{ topicId: string }> {
		await this.db.$transaction(async (tx) => {
			await tx.$queryRaw`SELECT id FROM "publicationTopic" WHERE id = ${topicId} FOR UPDATE`;
			const topic = await tx.publicationTopic.findUnique({
				where: { id: topicId },
				include: { publications: true },
			});
			if (!topic) throw new NotFoundException("Nie ma takiego tematu.");

			const source = topic.publications.find((row) => row.imageId || row.link);

			for (const channel of new Set(channels)) {
				const existing = topic.publications.find(
					(row) => row.channel === channel,
				);
				if (existing && !existing.archivedAt) {
					throw new ConflictException("Ten kanał jest już w temacie.");
				}
				if (existing) {
					await tx.publication.update({
						where: { id: existing.id },
						data: {
							archivedAt: null,
							status: "DRAFT",
							plannedAt: null,
							revision: { increment: 1 },
							events: { create: eventOf("RESTORED", author) },
						},
					});
					continue;
				}
				await tx.publication.create({
					data: {
						topicId,
						channel,
						link: source?.link,
						imageId: source?.imageId,
						events: { create: eventOf("CREATED", author) },
					},
				});
			}
		});

		return { topicId };
	}

	async update(
		input: UpdateInput,
		author: Author,
	): Promise<{ topicId: string }> {
		return this.change([input.id], async (tx, [row]) => {
			if (!row) return;
			requireRevision(row, input.revision);
			requireEditable(row);
			if (row.channel === "BLOG" && author.actor === "PERSON") {
				throw new BadRequestException(
					"Tekst wpisu zmienisz w jego pliku. Tu możesz dodać komentarz.",
				);
			}

			const textChanged = input.text !== undefined && input.text !== row.text;
			const mediaChanged =
				(input.link !== undefined && input.link !== row.link) ||
				(input.imageId !== undefined && input.imageId !== row.imageId) ||
				(input.videoId !== undefined && input.videoId !== row.videoId) ||
				(input.video !== undefined && input.video !== row.video);
			if (!textChanged && !mediaChanged) return;

			await requireFile(tx, input.imageId, "image/", "Nie ma takiej grafiki.");
			await requireFile(tx, input.videoId, "video/", "Nie ma takiego wideo.");
			await stopDelivery(tx, row);

			const events = [
				...(textChanged
					? [{ ...eventOf("TEXT_CHANGED", author), previousText: row.text }]
					: []),
				...(mediaChanged ? [eventOf("MEDIA_CHANGED", author)] : []),
				...(row.status === "APPROVED"
					? [eventOf("APPROVAL_WITHDRAWN", author)]
					: []),
			];

			await tx.publication.update({
				where: { id: row.id },
				data: {
					text: input.text,
					link: input.link,
					imageId: input.imageId,
					videoId: input.videoId,
					video:
						input.videoId === undefined ? input.video : input.videoId !== null,
					revision: { increment: 1 },
					status: row.status === "APPROVED" ? "REVIEW" : row.status,
					approvedRevision:
						row.status === "APPROVED" ? null : row.approvedRevision,
					events: { create: events },
				},
			});
		});
	}

	async plan(
		{ items }: PlanInput,
		author: Author,
	): Promise<{ topicId: string }> {
		const wanted = new Map(items.map((item) => [item.id, item]));

		return this.change([...wanted.keys()], async (tx, rows) => {
			for (const row of rows) {
				const item = wanted.get(row.id);
				if (!item) continue;
				requireEditable(row);
				if (row.status === "EXPIRED") {
					throw new BadRequestException(
						"Najpierw przenieś tę publikację do szkiców.",
					);
				}
				if (row.status === "APPROVED") await this.requireApprover(author);
				if (item.day) requireFuture(item.day);

				const plannedAt = item.day
					? plannedMoment(
							row.channel,
							item.day,
							item.time ??
								(row.plannedAt ? toZoned(row.plannedAt).time : undefined),
						)
					: null;
				if (plannedAt?.getTime() === row.plannedAt?.getTime()) continue;
				const held =
					row.delivery?.uncertain && (!plannedAt || row.status !== "APPROVED");
				const next = held ? heldDelivery : freshDelivery;

				await tx.publication.update({
					where: { id: row.id },
					data: {
						plannedAt,
						revision: { increment: 1 },
						approvedRevision:
							row.status === "APPROVED" ? row.revision + 1 : undefined,
						status: row.status === "IDEA" && plannedAt ? "DRAFT" : undefined,
						events: {
							create: {
								...eventOf("DATE_CHANGED", author),
								fromDate: row.plannedAt,
								toDate: plannedAt,
							},
						},
						delivery: row.delivery
							? { update: next(row.revision + 1) }
							: undefined,
					},
				});
			}
		});
	}

	async submit(ids: string[], author: Author): Promise<{ topicId: string }> {
		return this.change(ids, async (tx, rows) => {
			for (const row of rows) {
				requireStatus(
					row,
					["DRAFT"],
					"Do akceptacji możesz oddać tylko szkic.",
				);
				requireContent(row);
				await this.transition(tx, row, "REVIEW", "SUBMITTED", author);
			}
		});
	}

	async approve(
		{ items }: ApproveInput,
		author: Author,
	): Promise<{ topicId: string }> {
		await this.requireApprover(author);
		const seen = new Map(items.map((item) => [item.id, item.revision]));

		return this.change([...seen.keys()], async (tx, rows) => {
			for (const row of rows) {
				requireRevision(row, seen.get(row.id));
				requireStatus(
					row,
					["DRAFT", "REVIEW"],
					"Tej publikacji nie można teraz zaakceptować.",
				);
				requireContent(row);
				const [gap] = this.gapsOf(row);
				if (gap) throw new BadRequestException(gap);
				const fresh = freshDelivery(row.revision);
				await tx.publication.update({
					where: { id: row.id },
					data: {
						status: "APPROVED",
						approvedRevision: row.revision,
						delivery: this.sends(row)
							? { upsert: { create: fresh, update: fresh } }
							: undefined,
						events: { create: eventOf("APPROVED", author) },
					},
				});
			}
		});
	}

	async withdraw(ids: string[], author: Author): Promise<{ topicId: string }> {
		await this.requireApprover(author);
		return this.change(ids, async (tx, rows) => {
			for (const row of rows) {
				requireStatus(
					row,
					["APPROVED"],
					"Akceptację możesz cofnąć tylko do chwili, gdy post wyjdzie.",
				);
				requireIdle(row);
				await stopDelivery(tx, row);
				await this.transition(tx, row, "REVIEW", "APPROVAL_WITHDRAWN", author);
			}
		});
	}

	async toDraft(ids: string[], author: Author): Promise<{ topicId: string }> {
		return this.change(ids, async (tx, rows) => {
			for (const row of rows) {
				requireStatus(
					row,
					["IDEA", "REVIEW", "EXPIRED"],
					"Tej publikacji nie można przenieść do szkiców.",
				);
				if (row.status === "EXPIRED") {
					await tx.publication.update({
						where: { id: row.id },
						data: { plannedAt: null },
					});
				}
				await this.transition(tx, row, "DRAFT", "MOVED_TO_DRAFT", author);
			}
		});
	}

	async archive(ids: string[], author: Author): Promise<{ topicId: string }> {
		return this.change(ids, async (tx, rows) => {
			for (const row of rows) {
				requireStatus(
					row,
					[...OPEN_STATUSES, "EXPIRED"],
					"Z listy usuniesz tylko pomysł, szkic albo publikację przeterminowaną.",
				);
				await tx.publication.update({
					where: { id: row.id },
					data: {
						archivedAt: new Date(),
						events: { create: eventOf("ARCHIVED", author) },
					},
				});
			}
		});
	}

	async restore(ids: string[], author: Author): Promise<{ topicId: string }> {
		return this.change(
			ids,
			async (tx, rows) => {
				await tx.publication.updateMany({
					where: { id: { in: rows.map((row) => row.id) } },
					data: { archivedAt: null },
				});
				await tx.publicationEvent.createMany({
					data: rows.map((row) => ({
						...eventOf("RESTORED", author),
						publicationId: row.id,
					})),
				});
			},
			{ archived: true },
		);
	}

	async markPublished(
		id: string,
		author: Author,
	): Promise<{ topicId: string }> {
		await this.requireApprover(author);
		return this.change([id], async (tx, [row]) => {
			if (!row) return;
			requireIdle(row);
			const uncertain = row.delivery?.uncertain ?? false;
			const failed = uncertain || viewDelivery(row, true)?.state === "failed";
			const past = row.plannedAt && row.plannedAt.getTime() <= Date.now();
			if (row.channel !== "LINKEDIN" && !failed) {
				throw new BadRequestException(
					"Ręcznie oznaczysz tylko post na LinkedInie albo post ze stanem „Nie wyszło”.",
				);
			}
			requireStatus(
				row,
				uncertain ? ["APPROVED", "REVIEW", "DRAFT"] : ["APPROVED"],
				"Najpierw zaakceptuj ten post.",
			);
			await tx.publication.update({
				where: { id: row.id },
				data: {
					status: "PUBLISHED",
					plannedAt: failed && past ? undefined : new Date(),
					delivery: failed
						? { update: { state: "SENT", error: null, uncertain: false } }
						: undefined,
					events: { create: eventOf("PUBLISHED", author) },
				},
			});
		});
	}

	async retry(id: string, author: Author): Promise<{ topicId: string }> {
		await this.requireApprover(author);
		return this.change([id], async (tx, [row]) => {
			if (!row) return;
			if (
				row.status !== "APPROVED" ||
				viewDelivery(row, true)?.state !== "failed"
			) {
				throw new BadRequestException(
					"Spróbować ponownie możesz tylko wtedy, gdy post nie wyszedł.",
				);
			}
			if (!this.sends(row)) {
				throw new BadRequestException(
					"Publikowanie jest wyłączone, więc teraz nie da się spróbować ponownie.",
				);
			}
			await tx.publication.update({
				where: { id: row.id },
				data: {
					plannedAt: new Date(),
					delivery: { update: freshDelivery(row.revision) },
					events: { create: eventOf("DELIVERY_RETRIED", author) },
				},
			});
		});
	}

	async comment(
		input: CommentInput,
		author: Author,
	): Promise<{ topicId: string }> {
		return this.change([input.id], async (tx, [row]) => {
			if (!row) return;
			await tx.publicationComment.create({
				data: {
					...commentOf(author, input.body),
					quote: input.quote || null,
					publicationId: row.id,
				},
			});
			if (!input.sendBack) return;
			requireStatus(
				row,
				["REVIEW"],
				"Do poprawki możesz odesłać tylko to, co czeka na akceptację.",
			);
			await this.transition(tx, row, "DRAFT", "SENT_BACK", author);
		});
	}

	async resolveComment(
		id: string,
		resolved: boolean,
	): Promise<{ topicId: string }> {
		try {
			const comment = await this.db.publicationComment.update({
				where: { id },
				data: { resolvedAt: resolved ? new Date() : null },
				select: { publication: { select: { topicId: true } } },
			});
			return { topicId: comment.publication.topicId };
		} catch (cause) {
			if (
				cause instanceof Prisma.PrismaClientKnownRequestError &&
				cause.code === "P2025"
			) {
				throw new NotFoundException("Nie ma takiego komentarza.");
			}
			throw cause;
		}
	}

	async uploadImage(input: UploadImageInput): Promise<{ id: string }> {
		const content = Buffer.from(input.content, "base64");
		if (content.byteLength === 0 || content.byteLength > MEDIA.imageBytes) {
			throw new BadRequestException("Grafika może mieć najwyżej 1 MB.");
		}
		if (mediaTypeOf(content) !== input.mediaType) {
			throw new BadRequestException("Plik nie jest grafiką podanego typu.");
		}

		return this.store(content, input.mediaType);
	}

	async uploadVideo(encoded: string): Promise<{ id: string }> {
		const content = Buffer.from(encoded, "base64");
		if (content.byteLength === 0 || content.byteLength > MEDIA.videoBytes) {
			throw new BadRequestException("Wideo może mieć najwyżej 3 MB.");
		}
		if (content.subarray(4, 8).toString("latin1") !== "ftyp") {
			throw new BadRequestException("Wideo musi być plikiem MP4.");
		}

		return this.store(content, "video/mp4");
	}

	private async store(
		content: Buffer<ArrayBuffer>,
		mediaType: string,
	): Promise<{ id: string }> {
		const hash = createHash("sha256").update(content).digest("hex");
		return this.db.publicationImage.upsert({
			where: { hash },
			create: {
				hash,
				mediaType,
				size: content.byteLength,
				content,
			},
			update: {},
			select: { id: true },
		});
	}

	async image(id: string) {
		const image = await this.db.publicationImage.findUnique({ where: { id } });
		if (!image) throw new NotFoundException("Nie ma takiej grafiki.");
		return image;
	}

	private sends(row: Pick<PublicationRow, "channel">): boolean {
		return this.delivery.enabled && isDelivered(row.channel);
	}

	private gapsOf(row: PublicationRow): string[] {
		if (!this.sends(row) || !["DRAFT", "REVIEW"].includes(row.status)) {
			return [];
		}
		const instagram = row.channel === "INSTAGRAM";
		const past = row.plannedAt && row.plannedAt.getTime() <= Date.now();
		const wrongImage = row.image && row.image.mediaType !== "image/jpeg";
		const tooLong = instagram && row.text.length > DELIVERY.captionLimit;
		return [
			...(past ? ["Termin już minął, ustaw nowy."] : []),
			...(row.video && !row.videoId ? ["Brakuje pliku wideo."] : []),
			...(instagram && !row.imageId && !row.videoId
				? ["Brakuje grafiki albo wideo."]
				: []),
			...(wrongImage
				? [
						"Instagram i Facebook potrzebują pliku JPG. Dodaj grafikę ponownie, a planner sam ją zamieni.",
					]
				: []),
			...(tooLong
				? [
						`Tekst jest za długi. Instagram przyjmuje najwyżej ${CAPTION_LIMIT} znaków.`,
					]
				: []),
		];
	}

	private async mayApprove(author: Author): Promise<boolean> {
		return (
			author.actor === "PERSON" &&
			canApprovePublications(await workspaceRoleOf(author.userId, this.db))
		);
	}

	private async requireApprover(author: Author): Promise<void> {
		if (!(await this.mayApprove(author))) {
			throw new ForbiddenException(
				"To może zrobić tylko właściciel zalogowany w CRM.",
			);
		}
	}

	private async change(
		ids: string[],
		apply: (
			tx: Prisma.TransactionClient,
			rows: PublicationRow[],
		) => Promise<void>,
		{ archived = false }: { archived?: boolean } = {},
	): Promise<{ topicId: string }> {
		const unique = [...new Set(ids)];

		return this.db.$transaction(async (tx) => {
			await tx.$queryRaw`SELECT id FROM "publication" WHERE id IN (${Prisma.join(unique)}) ORDER BY id FOR UPDATE`;
			const rows = await tx.publication.findMany({
				where: {
					id: { in: unique },
					archivedAt: archived ? { not: null } : null,
				},
				include: rowInclude,
			});
			const [first] = rows;
			if (!first || rows.length !== unique.length) {
				throw new NotFoundException(
					"Nie ma już tej publikacji. Odśwież stronę.",
				);
			}
			await apply(tx, rows);
			return { topicId: first.topicId };
		});
	}

	private async transition(
		tx: Prisma.TransactionClient,
		row: PublicationRow,
		status: PublicationStatus,
		kind: PublicationEventKind,
		author: Author,
	): Promise<void> {
		await tx.publication.update({
			where: { id: row.id },
			data: {
				status,
				approvedRevision: null,
				events: { create: eventOf(kind, author) },
			},
		});
	}
}

export function today(): string {
	return toZoned(new Date()).day;
}

export function plannedMoment(
	channel: PublicationRow["channel"],
	day: string,
	time?: string | null,
): Date {
	return fromZoned(day, channel === "BLOG" ? "00:00" : (time ?? DEFAULT_TIME));
}

export function eventOf(kind: PublicationEventKind, author: Author) {
	return { kind, actor: author.actor, authorName: author.name };
}

export function commentOf(author: Author, body: string) {
	return { actor: author.actor, authorName: author.name, body };
}

export function hasContent(
	row: Pick<PublicationRow, "channel" | "text" | "imageId" | "videoId">,
): boolean {
	return row.channel === "STORY"
		? row.imageId !== null || row.videoId !== null
		: row.text.trim().length > 0;
}

function requireFuture(day: string): void {
	if (day <= today()) {
		throw new BadRequestException("Najwcześniejszy termin to jutro.");
	}
}

function requireEditable(row: PublicationRow): void {
	if (row.status === "PUBLISHED") {
		throw new BadRequestException(
			"To już opublikowane, więc tego nie zmienisz.",
		);
	}
	if (row.status === "SCHEDULED") {
		throw new BadRequestException(
			"Ten post jest już zaplanowany poza plannerem, więc tu go nie zmienisz.",
		);
	}
	requireIdle(row);
}

async function stopDelivery(
	tx: Prisma.TransactionClient,
	{ delivery, revision }: PublicationRow,
): Promise<void> {
	if (!delivery) return;
	const where = { id: delivery.id };
	if (delivery.uncertain) {
		await tx.publicationDelivery.update({
			where,
			data: heldDelivery(revision),
		});
		return;
	}
	await tx.publicationDelivery.delete({ where });
}

function requireIdle(row: PublicationRow): void {
	if (row.delivery && BUSY_STATES.includes(row.delivery.state)) {
		throw new ConflictException(
			"Ten post właśnie się publikuje. Poczekaj kilka minut.",
		);
	}
}

async function requireFile(
	tx: Prisma.TransactionClient,
	id: string | null | undefined,
	kind: string,
	message: string,
): Promise<void> {
	if (!id) return;
	const found = await tx.publicationImage.count({
		where: { id, mediaType: { startsWith: kind } },
	});
	if (!found) throw new BadRequestException(message);
}

function requireStatus(
	row: PublicationRow,
	allowed: PublicationStatus[],
	message: string,
): void {
	if (!allowed.includes(row.status)) throw new BadRequestException(message);
}

function requireRevision(row: PublicationRow, seen: number | undefined): void {
	if (row.revision !== seen) {
		throw new ConflictException(
			"Ta publikacja zmieniła się w międzyczasie. Sprawdź nową wersję.",
		);
	}
}

function requireContent(row: PublicationRow): void {
	if (!hasContent(row)) {
		throw new BadRequestException(
			row.channel === "STORY"
				? "Brakuje grafiki albo wideo do Story."
				: "Brakuje tekstu.",
		);
	}
}

function pathOf(link: string): string {
	return new URL(link).pathname.replace(/\/$/, "");
}

function mediaTypeOf(content: Buffer): string | null {
	if (
		content.subarray(0, 4).toString("latin1") === "RIFF" &&
		content.subarray(8, 12).toString("latin1") === "WEBP"
	) {
		return "image/webp";
	}
	if (content.subarray(0, 8).toString("hex") === "89504e470d0a1a0a") {
		return "image/png";
	}
	if (content.subarray(0, 3).toString("hex") === "ffd8ff") {
		return "image/jpeg";
	}
	return null;
}

function viewDelivery(
	row: {
		status: PublicationStatus;
		plannedAt: Date | null;
		delivery: DeliveryRow | null;
	},
	publishes: boolean,
): DeliveryView | null {
	const { delivery } = row;
	if (!delivery) return null;
	const { error, uncertain, note, permalink } = delivery;
	const due = row.plannedAt !== null && row.plannedAt.getTime() <= Date.now();
	const shared = { due, error, uncertain, note, permalink };

	if (delivery.state === "SENT") return { ...shared, state: "sent" };
	if (delivery.state === "FAILED") return { ...shared, state: "failed" };
	if (BUSY_STATES.includes(delivery.state)) {
		return { ...shared, state: "sending" };
	}
	const late = row.plannedAt !== null && row.plannedAt < lateBefore();
	return late
		? { ...shared, state: "failed", error: error ?? LATE_MESSAGE }
		: { ...shared, state: publishes ? "waiting" : "paused" };
}

function serializeCard(row: CardRow, publishes: boolean): PublicationCard {
	const planned = row.plannedAt ? toZoned(row.plannedAt) : null;

	return {
		id: row.id,
		topicId: row.topicId,
		title: row.topic.title,
		channel: row.channel,
		status: row.status,
		day: planned?.day ?? null,
		time: planned && row.channel !== "BLOG" ? planned.time : null,
		imageId: row.imageId,
		openComments: row._count.comments,
		delivery: viewDelivery(row, publishes),
		revision: row.revision,
	};
}

function serializeDetail(
	row: DetailRow,
	publishes: boolean,
): Omit<PublicationDetail, "gaps"> {
	return {
		...serializeCard(row, publishes),
		text: row.text,
		previousText: previousText(row),
		link: row.link,
		linkLine: linkLine(row.channel, row.link, row.text),
		video: row.video,
		videoId: row.videoId,
		imageType: row.image?.mediaType ?? null,
		comments: row.comments.map((comment) => ({
			id: comment.id,
			actor: comment.actor,
			authorName: comment.authorName,
			body: comment.body,
			quote: comment.quote,
			resolved: comment.resolvedAt !== null,
			createdAt: comment.createdAt.toISOString(),
		})),
		events: row.events.map((event) => ({
			id: event.id,
			kind: event.kind,
			actor: event.actor,
			authorName: event.authorName,
			fromDate: event.fromDate?.toISOString() ?? null,
			toDate: event.toDate?.toISOString() ?? null,
			createdAt: event.createdAt.toISOString(),
		})),
	};
}

function previousText(row: DetailRow): string | null {
	let baseline: string | null = null;
	let actor: string | null = null;

	for (const event of [...row.events].reverse()) {
		if (event.kind === "SENT_BACK" || event.kind === "APPROVED") break;
		if (event.kind !== "TEXT_CHANGED") continue;
		if (actor && event.actor !== actor) break;
		actor = event.actor;
		baseline = event.previousText;
	}

	return baseline?.trim() && baseline !== row.text ? baseline : null;
}
