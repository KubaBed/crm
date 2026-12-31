import {
	PublicationActor,
	PublicationChannel,
	PublicationEventKind,
	PublicationStatus,
} from "@crm/db/enums";
import { z } from "zod";
import { MEDIA } from "./publication-delivery-config";

const id = z.string().min(1).max(64);
const ids = z.array(id).min(1).max(20);
const day = z.iso.date("Podaj datę w formacie RRRR-MM-DD.");
const time = z
	.string()
	.regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Podaj godzinę w formacie GG:MM.");
const text = z.string().max(60_000);
const link = z.url({ protocol: /^https?$/ }).max(500);

const channel = z.enum(PublicationChannel);
const status = z.enum(PublicationStatus);
const actor = z.enum(PublicationActor);

export const boardInput = z.object({ from: day, to: day });
export type BoardInput = z.infer<typeof boardInput>;

const delivery = z.object({
	state: z.enum(["waiting", "paused", "sending", "sent", "failed"]),
	due: z.boolean(),
	error: z.string().nullable(),
	uncertain: z.boolean(),
	note: z.string().nullable(),
	permalink: z.string().nullable(),
});
export type DeliveryView = z.infer<typeof delivery>;

export const publicationCard = z.object({
	id: z.string(),
	topicId: z.string(),
	title: z.string(),
	channel,
	status,
	day: z.string().nullable(),
	time: z.string().nullable(),
	imageId: z.string().nullable(),
	openComments: z.number(),
	delivery: delivery.nullable(),
	revision: z.number(),
});
export type PublicationCard = z.infer<typeof publicationCard>;

export const boardOutput = z.object({
	today: z.string(),
	syncedAt: z.string().nullable(),
	publishes: z.boolean(),
	planned: z.array(publicationCard),
	queue: z.array(publicationCard),
});
export type Board = z.infer<typeof boardOutput>;

export const reviewCountOutput = z.object({
	count: z.number(),
	failed: z.number(),
});

const rhythmCell = z.object({
	channel,
	published: z.number(),
	planned: z.number(),
});

export const rhythmOutput = z.object({
	today: z.string(),
	weeks: z.array(z.object({ start: z.string(), cells: z.array(rhythmCell) })),
	withoutPost: z.array(
		z.object({ topicId: z.string(), title: z.string(), day: z.string() }),
	),
});
export type Rhythm = z.infer<typeof rhythmOutput>;

export const topicInput = z.object({ id });

const publicationComment = z.object({
	id: z.string(),
	actor,
	authorName: z.string(),
	body: z.string(),
	quote: z.string().nullable(),
	resolved: z.boolean(),
	createdAt: z.string(),
});

const publicationEvent = z.object({
	id: z.string(),
	kind: z.enum(PublicationEventKind),
	actor,
	authorName: z.string(),
	fromDate: z.string().nullable(),
	toDate: z.string().nullable(),
	createdAt: z.string(),
});

export const publicationDetail = publicationCard.extend({
	text: z.string(),
	previousText: z.string().nullable(),
	link: z.string().nullable(),
	linkLine: z.string().nullable(),
	video: z.boolean(),
	videoId: z.string().nullable(),
	imageType: z.string().nullable(),
	gaps: z.array(z.string()),
	comments: z.array(publicationComment),
	events: z.array(publicationEvent),
});
export type PublicationDetail = z.infer<typeof publicationDetail>;

export const topicOutput = z.object({
	id: z.string(),
	slug: z.string(),
	title: z.string(),
	today: z.string(),
	canApprove: z.boolean(),
	publishes: z.boolean(),
	publications: z.array(publicationDetail),
});
export type Topic = z.infer<typeof topicOutput>;

export const createDraftInput = z.object({
	title: z.string().trim().min(1, "Wpisz temat.").max(160),
	channels: z.array(channel).min(1, "Wybierz co najmniej jeden kanał.").max(5),
	day: day.nullish(),
	time: time.nullish(),
	brief: z.string().trim().max(4000).optional(),
});
export type CreateDraftInput = z.infer<typeof createDraftInput>;

export const addChannelsInput = z.object({
	topicId: id,
	channels: z.array(channel).min(1).max(5),
});
export type AddChannelsInput = z.infer<typeof addChannelsInput>;

export const updateInput = z.object({
	id,
	revision: z.number().int().positive(),
	text: text.optional(),
	link: link.nullable().optional(),
	imageId: id.nullable().optional(),
	videoId: id.nullable().optional(),
	video: z.boolean().optional(),
});
export type UpdateInput = z.infer<typeof updateInput>;

export const planInput = z.object({
	items: z
		.array(z.object({ id, day: day.nullable(), time: time.nullish() }))
		.min(1)
		.max(20),
});
export type PlanInput = z.infer<typeof planInput>;

export const approveInput = z.object({
	items: z
		.array(z.object({ id, revision: z.number().int().positive() }))
		.min(1)
		.max(20),
});
export type ApproveInput = z.infer<typeof approveInput>;

export const idsInput = z.object({ ids });

export const commentInput = z.object({
	id,
	body: z.string().trim().min(1, "Napisz, co poprawić.").max(4000),
	quote: z.string().trim().max(400).nullish(),
	sendBack: z.boolean().default(false),
});
export type CommentInput = z.infer<typeof commentInput>;

export const resolveCommentInput = z.object({ id, resolved: z.boolean() });

export const retryInput = z.object({ id });

export const markPublishedInput = z.object({ id });

export const topicRefOutput = z.object({ topicId: z.string() });

export const uploadImageInput = z.object({
	mediaType: z.enum(["image/webp", "image/png", "image/jpeg"]),
	content: z.base64().max(Math.ceil(MEDIA.imageBytes / 3) * 4),
});
export type UploadImageInput = z.infer<typeof uploadImageInput>;

export const uploadVideoInput = z.object({
	content: z.base64().max(Math.ceil(MEDIA.videoBytes / 3) * 4),
});

export const uploadImageOutput = z.object({ id: z.string() });

const importedPublication = z
	.object({
		channel,
		status: z.enum([
			"IDEA",
			"DRAFT",
			"REVIEW",
			"SCHEDULED",
			"PUBLISHED",
			"EXPIRED",
		]),
		day: day.nullish(),
		time: time.nullish(),
		text: text.default(""),
		link: link.nullish(),
		video: z.boolean().default(false),
		imageId: id.nullish(),
		externalId: z.string().max(200).nullish(),
		note: z.string().trim().max(4000).nullish(),
	})
	.refine(
		(item) =>
			!["SCHEDULED", "PUBLISHED"].includes(item.status) ||
			(item.day && (item.externalId || item.link)),
		"Stan „Zaplanowane” albo „Opublikowane” wymaga daty oraz linku lub identyfikatora.",
	);
export type ImportedPublication = z.infer<typeof importedPublication>;

export const importInput = z.object({
	topics: z
		.array(
			z.object({
				slug: z.string().regex(/^[a-z0-9][a-z0-9-]{0,159}$/),
				title: z.string().trim().min(1).max(160),
				publications: z.array(importedPublication).min(1).max(5),
			}),
		)
		.min(1)
		.max(20),
});
export type ImportInput = z.infer<typeof importInput>;

export const importOutput = z.object({
	created: z.number(),
	updated: z.number(),
	unchanged: z.number(),
	skipped: z.number(),
});
export type ImportResult = z.infer<typeof importOutput>;
