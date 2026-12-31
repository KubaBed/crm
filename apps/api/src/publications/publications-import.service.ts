import type { Db, Prisma } from "@crm/db";
import { Injectable } from "@nestjs/common";
import { InjectDatabase } from "../database/database.constants";
import type { Author } from "./publication-author";
import type {
	ImportedPublication,
	ImportInput,
	ImportResult,
} from "./publications.contracts";
import { commentOf, eventOf, plannedMoment } from "./publications.service";

type Outcome = keyof ImportResult;
type ExistingRow = Prisma.PublicationGetPayload<object>;

@Injectable()
export class PublicationsImportService {
	constructor(@InjectDatabase() private readonly db: Db) {}

	async run({ topics }: ImportInput, author: Author): Promise<ImportResult> {
		const result: ImportResult = {
			created: 0,
			updated: 0,
			unchanged: 0,
			skipped: 0,
		};

		for (const topic of topics) {
			const outcomes = await this.db.$transaction(async (tx) => {
				const { id } = await tx.publicationTopic.upsert({
					where: { slug: topic.slug },
					create: { slug: topic.slug, title: topic.title },
					update: { title: topic.title },
					select: { id: true },
				});
				await tx.$queryRaw`SELECT id FROM "publication" WHERE "topicId" = ${id} ORDER BY id FOR UPDATE`;

				const done: Outcome[] = [];
				for (const item of topic.publications) {
					done.push(await this.one(tx, id, item, author));
				}
				return done;
			});

			for (const outcome of outcomes) result[outcome] += 1;
		}

		return result;
	}

	private async one(
		tx: Prisma.TransactionClient,
		topicId: string,
		item: ImportedPublication,
		author: Author,
	): Promise<Outcome> {
		const existing = await tx.publication.findUnique({
			where: { topicId_channel: { topicId, channel: item.channel } },
			include: { delivery: { select: { id: true } } },
		});
		const plannedAt = item.day
			? plannedMoment(item.channel, item.day, item.time)
			: null;
		const content = {
			text: item.text,
			link: item.link ?? null,
			video: item.video,
			imageId: item.imageId ?? null,
		};

		if (!existing) {
			await tx.publication.create({
				data: {
					...content,
					topicId,
					channel: item.channel,
					status: item.status,
					plannedAt,
					externalId: item.externalId ?? null,
					syncedAt: new Date(),
					events: {
						create: eventOf(
							item.status === "PUBLISHED" || item.status === "SCHEDULED"
								? item.status
								: "CREATED",
							author,
						),
					},
					comments: item.note
						? { create: commentOf(author, item.note) }
						: undefined,
				},
			});
			return "created";
		}

		if (existing.archivedAt) return "skipped";
		if (existing.delivery) return "unchanged";

		const data = refresh(existing, item, content, plannedAt, author);
		await tx.publication.update({
			where: { id: existing.id },
			data: { ...data, syncedAt: new Date() },
		});
		return data ? "updated" : "unchanged";
	}
}

function refresh(
	existing: ExistingRow,
	item: ImportedPublication,
	content: Pick<ExistingRow, "text" | "link" | "video" | "imageId">,
	plannedAt: Date | null,
	author: Author,
): Prisma.PublicationUncheckedUpdateInput | null {
	const textChanged = content.text !== existing.text;
	const contentChanged =
		textChanged ||
		content.link !== existing.link ||
		content.video !== existing.video ||
		content.imageId !== existing.imageId;
	const textEvent = textChanged
		? [{ ...eventOf("TEXT_CHANGED", author), previousText: existing.text }]
		: [];

	if (item.status === "PUBLISHED" || item.status === "SCHEDULED") {
		if (existing.status === "PUBLISHED" && item.status === "SCHEDULED") {
			return null;
		}
		const moved = plannedAt?.getTime() !== existing.plannedAt?.getTime();
		const externalId = item.externalId ?? existing.externalId;
		const advanced = existing.status !== item.status;
		if (
			!advanced &&
			!contentChanged &&
			!moved &&
			externalId === existing.externalId
		) {
			return null;
		}
		return {
			...content,
			status: item.status,
			plannedAt,
			externalId,
			revision: { increment: 1 },
			events: {
				create: [
					...textEvent,
					...(advanced ? [eventOf(item.status, author)] : []),
				],
			},
		};
	}

	const mirrored =
		item.channel === "BLOG" &&
		existing.status !== "PUBLISHED" &&
		existing.status !== "SCHEDULED";
	if (!mirrored || !contentChanged) return null;

	const approved = existing.status === "APPROVED";
	return {
		...content,
		revision: { increment: 1 },
		status: approved ? "REVIEW" : existing.status,
		approvedRevision: approved ? null : existing.approvedRevision,
		events: {
			create: [
				...textEvent,
				...(textChanged ? [] : [eventOf("MEDIA_CHANGED", author)]),
				...(approved ? [eventOf("APPROVAL_WITHDRAWN", author)] : []),
			],
		},
	};
}
