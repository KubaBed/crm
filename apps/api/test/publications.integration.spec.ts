import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { API_KEY_HEADER, WORKSPACE_ID } from "@crm/auth";
import { db } from "@crm/db";
import { ConfigService } from "@nestjs/config";
import { type Author, authorOf } from "../src/publications/publication-author";
import {
	addDays,
	fromZoned,
	mondayOf,
	toZoned,
} from "../src/publications/publication-days";
import {
	importInput,
	type PublicationDetail,
} from "../src/publications/publications.contracts";
import {
	PublicationsService,
	today,
} from "../src/publications/publications.service";
import { PublicationsDeliveryService } from "../src/publications/publications-delivery.service";
import { PublicationsImportService } from "../src/publications/publications-import.service";
import type { AuthedTrpcContext } from "../src/trpc/context.types";
import { SessionOnlyMiddleware } from "../src/trpc/middlewares/session-only.middleware";

const suffix = process.env.TEST_RUN_ID ?? "publications-spec";
const ownerId = `owner-${suffix}`;
const memberId = `member-${suffix}`;
const slugPrefix = `spec-${suffix}`.toLowerCase().replace(/[^a-z0-9-]/g, "-");

const service = new PublicationsService(
	db,
	new PublicationsDeliveryService(db, new ConfigService({})),
);
const imports = new PublicationsImportService(db);

const owner: Author = { userId: ownerId, name: "Owner", actor: "PERSON" };
const member: Author = { userId: memberId, name: "Member", actor: "PERSON" };
const assistant: Author = {
	userId: ownerId,
	name: "Claude",
	actor: "ASSISTANT",
};

const soon = addDays(today(), 7);
const later = addDays(today(), 9);
const topicIds: string[] = [];
let createdWorkspace = false;

async function draft(
	channels: PublicationDetail["channel"][] = ["FACEBOOK"],
	text = "First version",
) {
	const { topicId } = await service.createDraft(
		{ title: "Spec topic", channels, day: soon, time: "10:00" },
		assistant,
	);
	topicIds.push(topicId);
	for (const item of (await service.topic(topicId, owner)).publications) {
		await service.update(
			{ id: item.id, revision: item.revision, text },
			assistant,
		);
	}
	return topicId;
}

async function read(topicId: string, channel = "FACEBOOK") {
	const topic = await service.topic(topicId, owner);
	const found = topic.publications.find((item) => item.channel === channel);
	if (!found) throw new Error(`No ${channel} in topic`);
	return found;
}

async function approve(topicId: string, author = owner) {
	const item = await read(topicId);
	return service.approve(
		{ items: [{ id: item.id, revision: item.revision }] },
		author,
	);
}

function importTopic(slug: string, publications: unknown[]) {
	return importInput.parse({
		topics: [{ slug: `${slugPrefix}-${slug}`, title: slug, publications }],
	});
}

async function imported(slug: string, channel: string) {
	const topic = await db.publicationTopic.findUniqueOrThrow({
		where: { slug: `${slugPrefix}-${slug}` },
	});
	return { topicId: topic.id, item: await read(topic.id, channel) };
}

async function cleanUp() {
	await db.publicationTopic.deleteMany({
		where: {
			OR: [{ id: { in: topicIds } }, { slug: { startsWith: slugPrefix } }],
		},
	});
}

beforeAll(async () => {
	await cleanUp();
	createdWorkspace = !(await db.organization.count({
		where: { id: WORKSPACE_ID },
	}));
	if (createdWorkspace) {
		await db.organization.create({
			data: {
				id: WORKSPACE_ID,
				name: "CRM",
				slug: "crm",
				createdAt: new Date(),
			},
		});
	}
	for (const [id, role] of [
		[ownerId, "owner"],
		[memberId, "member"],
	] as const) {
		await db.user.upsert({
			where: { id },
			create: {
				id,
				name: role,
				email: `${id}@publications.test`,
				emailVerified: true,
			},
			update: {},
		});
		await db.member.upsert({
			where: {
				organizationId_userId: { organizationId: WORKSPACE_ID, userId: id },
			},
			create: {
				id: `m-${id}`,
				organizationId: WORKSPACE_ID,
				userId: id,
				role,
				createdAt: new Date(),
			},
			update: { role },
		});
	}
});

afterAll(async () => {
	await cleanUp();
	await db.member.deleteMany({
		where: { userId: { in: [ownerId, memberId] } },
	});
	await db.user.deleteMany({ where: { id: { in: [ownerId, memberId] } } });
	if (createdWorkspace) {
		await db.organization.delete({ where: { id: WORKSPACE_ID } });
	}
});

describe("publication days", () => {
	it("keeps the Warsaw hour on both sides of a clock change", () => {
		expect(fromZoned("2027-01-14", "10:00").toISOString()).toBe(
			"2027-01-14T09:00:00.000Z",
		);
		expect(fromZoned("2027-07-14", "10:00").toISOString()).toBe(
			"2027-07-14T08:00:00.000Z",
		);
		for (const day of ["2027-03-28", "2027-10-31"]) {
			expect(toZoned(fromZoned(day, "10:00"))).toEqual({ day, time: "10:00" });
			expect(toZoned(fromZoned(day, "00:00"))).toEqual({ day, time: "00:00" });
		}
	});

	it("starts a week on Monday", () => {
		expect(mondayOf("2027-01-03")).toBe("2026-12-28");
		expect(mondayOf("2026-12-28")).toBe("2026-12-28");
	});
});

describe("who may approve", () => {
	it("treats a request with an API key as the assistant", () => {
		const user = { id: ownerId, name: "Anna Nowak" };
		const context = (headers: Record<string, string>) =>
			({ user, req: { headers } }) as unknown as AuthedTrpcContext;

		expect(authorOf(context({ [API_KEY_HEADER]: "crm_x" })).actor).toBe(
			"ASSISTANT",
		);
		expect(authorOf(context({}))).toEqual({
			userId: ownerId,
			name: "Anna",
			actor: "PERSON",
		});
	});

	it("stops an API key before the approval procedure runs", async () => {
		const next = () => Promise.resolve("ran");
		const run = (headers: Record<string, string>) =>
			new SessionOnlyMiddleware().use({
				ctx: { req: { headers } },
				next,
			} as never) as Promise<unknown>;

		await expect(run({ [API_KEY_HEADER]: "crm_x" })).rejects.toThrow();
		expect(await run({})).toBe("ran");
	});

	it("refuses the assistant and a member, accepts the owner", async () => {
		const topicId = await draft();
		await expect(approve(topicId, assistant)).rejects.toThrow("właściciel");
		await expect(approve(topicId, member)).rejects.toThrow("właściciel");
		expect((await service.topic(topicId, member)).canApprove).toBe(false);
		expect((await read(topicId)).status).toBe("DRAFT");

		await approve(topicId);
		expect((await read(topicId)).status).toBe("APPROVED");
		await expect(
			service.withdraw([(await read(topicId)).id], assistant),
		).rejects.toThrow("właściciel");
	});
});

describe("approval covers what was seen", () => {
	it("rejects an approval of an outdated text or date", async () => {
		const topicId = await draft();
		const seen = await read(topicId);
		await service.update(
			{ id: seen.id, revision: seen.revision, text: "Second version" },
			assistant,
		);
		const stale = { items: [{ id: seen.id, revision: seen.revision }] };
		await expect(service.approve(stale, owner)).rejects.toThrow("zmieniła się");

		const current = await read(topicId);
		await service.plan(
			{ items: [{ id: current.id, day: later, time: "12:00" }] },
			assistant,
		);
		await expect(
			service.approve(
				{ items: [{ id: current.id, revision: current.revision }] },
				owner,
			),
		).rejects.toThrow("zmieniła się");
	});

	it("withdraws the approval when the text changes", async () => {
		const topicId = await draft();
		await approve(topicId);
		const approved = await read(topicId);
		await service.update(
			{ id: approved.id, revision: approved.revision, text: "Changed" },
			assistant,
		);
		const changed = await read(topicId);
		expect(changed.status).toBe("REVIEW");
		expect(changed.previousText).toBe("First version");
		expect(changed.events.map((event) => event.kind)).toContain(
			"APPROVAL_WITHDRAWN",
		);
	});

	it("approves all channels or none", async () => {
		const topicId = await draft(["FACEBOOK", "STORY"]);
		const topic = await service.topic(topicId, owner);
		await expect(
			service.approve(
				{
					items: topic.publications.map(({ id, revision }) => ({
						id,
						revision,
					})),
				},
				owner,
			),
		).rejects.toThrow("Brakuje");
		expect((await read(topicId)).status).toBe("DRAFT");
	});

	it("lets only the owner move an approved date and keeps the approval", async () => {
		const topicId = await draft();
		await approve(topicId);
		const { id } = await read(topicId);
		const move = { items: [{ id, day: later, time: "10:00" }] };
		await expect(service.plan(move, assistant)).rejects.toThrow("właściciel");
		await service.plan(move, owner);
		expect(await read(topicId)).toMatchObject({
			status: "APPROVED",
			day: later,
			time: "10:00",
		});
		const row = await db.publication.findUniqueOrThrow({ where: { id } });
		expect(row.approvedRevision).toBe(row.revision);
	});
});

describe("planning and review", () => {
	it("does not plan for today or earlier", async () => {
		const { id } = await read(await draft());
		await expect(
			service.plan({ items: [{ id, day: today() }] }, owner),
		).rejects.toThrow("jutro");
	});

	it("sends work back with a comment and returns it to review", async () => {
		const topicId = await draft();
		const { id } = await read(topicId);
		await service.submit([id], assistant);
		expect((await read(topicId)).status).toBe("REVIEW");
		await service.comment({ id, body: "Shorter", sendBack: true }, owner);
		expect(await read(topicId)).toMatchObject({
			status: "DRAFT",
			openComments: 1,
		});
		await expect(
			service.comment({ id, body: "Again", sendBack: true }, owner),
		).rejects.toThrow();
		expect((await read(topicId)).comments).toHaveLength(1);
	});

	it("counts one decision for channels planned together", async () => {
		const before = (await service.reviewCount()).count;
		const topicId = await draft(["FACEBOOK", "INSTAGRAM", "LINKEDIN"]);
		const topic = await service.topic(topicId, owner);
		await service.submit(
			topic.publications.map((item) => item.id),
			assistant,
		);
		expect((await service.reviewCount()).count).toBe(before + 2);
	});

	it("archives a draft, restores it, and refuses an approved one", async () => {
		const topicId = await draft();
		const { id } = await read(topicId);
		await service.archive([id], owner);
		expect((await service.topic(topicId, owner)).publications).toHaveLength(0);
		await service.restore([id], owner);
		await approve(topicId);
		await expect(service.archive([id], assistant)).rejects.toThrow();
	});

	it("does not let a person edit a blog mirror", async () => {
		const topicId = await draft(["BLOG"]);
		const { id, revision } = await read(topicId, "BLOG");
		await expect(
			service.update({ id, revision, text: "x" }, owner),
		).rejects.toThrow("Tekst wpisu");
	});
});

describe("import", () => {
	const post = {
		channel: "FACEBOOK",
		status: "SCHEDULED",
		day: soon,
		time: "10:00",
		text: "Scheduled",
		externalId: "ext-1",
	};

	it("needs a date and a reference for work that is live", () => {
		expect(() =>
			importTopic("bad", [{ ...post, externalId: undefined }]),
		).toThrow();
	});

	it("is repeatable, advances the status and never goes back", async () => {
		expect(await imports.run(importTopic("live", [post]), assistant)).toEqual({
			created: 1,
			updated: 0,
			unchanged: 0,
			skipped: 0,
		});
		expect(
			(await imports.run(importTopic("live", [post]), assistant)).unchanged,
		).toBe(1);

		const { item } = await imported("live", "FACEBOOK");
		await expect(
			service.plan({ items: [{ id: item.id, day: later }] }, owner),
		).rejects.toThrow("poza plannerem");

		const published = { ...post, status: "PUBLISHED" };
		await imports.run(importTopic("live", [published]), assistant);
		await imports.run(importTopic("live", [post]), assistant);
		expect((await imported("live", "FACEBOOK")).item.status).toBe("PUBLISHED");
	});

	it("keeps planner edits of a social draft and refreshes a blog draft", async () => {
		const drafts = [
			{ channel: "FACEBOOK", status: "DRAFT", text: "From file" },
			{ channel: "BLOG", status: "REVIEW", text: "Blog v1" },
		];
		await imports.run(importTopic("drafts", drafts), assistant);
		const social = (await imported("drafts", "FACEBOOK")).item;
		await service.update(
			{ id: social.id, revision: social.revision, text: "Edited here" },
			owner,
		);
		const blog = (await imported("drafts", "BLOG")).item;
		await service.approve(
			{ items: [{ id: blog.id, revision: blog.revision }] },
			owner,
		);

		await imports.run(
			importTopic("drafts", [drafts[0], { ...drafts[1], text: "Blog v2" }]),
			assistant,
		);
		expect((await imported("drafts", "FACEBOOK")).item.text).toBe(
			"Edited here",
		);
		expect((await imported("drafts", "BLOG")).item).toMatchObject({
			text: "Blog v2",
			status: "REVIEW",
			previousText: "Blog v1",
		});
	});

	it("marks an approved post as live when its source says so and names the assistant", async () => {
		const linkedin = {
			channel: "LINKEDIN",
			status: "REVIEW",
			text: "Approved",
		};
		await imports.run(importTopic("approved", [linkedin]), assistant);
		const { item } = await imported("approved", "LINKEDIN");
		await service.approve(
			{ items: [{ id: item.id, revision: item.revision }] },
			owner,
		);

		const live = {
			...linkedin,
			status: "PUBLISHED",
			day: today(),
			externalId: "ext-2",
		};
		expect(
			(await imports.run(importTopic("approved", [live]), assistant)).updated,
		).toBe(1);
		const after = (await imported("approved", "LINKEDIN")).item;
		expect(after.status).toBe("PUBLISHED");
		expect(after.events.at(-1)).toMatchObject({
			kind: "PUBLISHED",
			actor: "ASSISTANT",
		});
	});

	it("does not bring back what was removed", async () => {
		const idea = [{ channel: "LINKEDIN", status: "IDEA", text: "" }];
		await imports.run(importTopic("gone", idea), assistant);
		const { item } = await imported("gone", "LINKEDIN");
		await service.archive([item.id], owner);
		expect(
			(await imports.run(importTopic("gone", idea), assistant)).skipped,
		).toBe(1);
	});
});

describe("images", () => {
	const png = Buffer.concat([
		Buffer.from("89504e470d0a1a0a", "hex"),
		Buffer.from(suffix),
	]);

	it("stores one copy and rejects a mislabelled file", async () => {
		const upload = (mediaType: "image/png" | "image/webp") =>
			service.uploadImage({ mediaType, content: png.toString("base64") });
		const first = await upload("image/png");
		expect((await upload("image/png")).id).toBe(first.id);
		await expect(upload("image/webp")).rejects.toThrow("typu");
		await db.publicationImage.delete({ where: { id: first.id } });
	});
});
