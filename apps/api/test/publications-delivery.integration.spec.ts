import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
} from "bun:test";
import { WORKSPACE_ID } from "@crm/auth";
import { db } from "@crm/db";
import { ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import request from "supertest";
import type { Author } from "../src/publications/publication-author";
import { addDays } from "../src/publications/publication-days";
import { facebookText } from "../src/publications/publication-delivery";
import { DELIVERY } from "../src/publications/publication-delivery-config";
import {
	importInput,
	type PublicationDetail,
} from "../src/publications/publications.contracts";
import { PublicationsController } from "../src/publications/publications.controller";
import {
	PublicationsService,
	today,
} from "../src/publications/publications.service";
import { PublicationsDeliveryService } from "../src/publications/publications-delivery.service";
import { PublicationsImportService } from "../src/publications/publications-import.service";
import { FakeMeta, PAGE_ID } from "./fake-meta";

const ownerId = `owner-delivery-${process.env.TEST_RUN_ID ?? "spec"}`;
const owner: Author = { userId: ownerId, name: "Owner", actor: "PERSON" };
const assistant: Author = { ...owner, name: "Claude", actor: "ASSISTANT" };

const meta = new FakeMeta();
const delivery = new PublicationsDeliveryService(
	db,
	new ConfigService({
		META_PAGE_ID: PAGE_ID,
		META_ACCESS_TOKEN: "test",
		META_GRAPH_URL: meta.url,
	}),
);
const service = new PublicationsService(db, delivery);
const planOnly = new PublicationsService(
	db,
	new PublicationsDeliveryService(db, new ConfigService({})),
);

const JPEG = Buffer.from("ffd8ffe000104a464946", "hex").toString("base64");
const PNG = Buffer.from("89504e470d0a1a0a00", "hex").toString("base64");
const MP4 = Buffer.from("0000001866747970", "hex").toString("base64");
const MINUTE = 60_000;
const topicIds: string[] = [];
const fileIds: string[] = [];
let createdWorkspace = false;
let jpeg = "";
let video = "";
let count = 0;

type Channel = PublicationDetail["channel"];
type Patch = { video?: boolean; imageId?: string | null; link?: string };

async function draft(channel: Channel, patch: Patch = {}) {
	count += 1;
	const { topicId } = await service.createDraft(
		{ title: "Delivery", channels: [channel], day: addDays(today(), 3) },
		assistant,
	);
	topicIds.push(topicId);
	const item = await read(topicId);
	await service.update(
		{
			id: item.id,
			revision: item.revision,
			text: `Post number ${count}`,
			imageId: patch.imageId === undefined ? jpeg : patch.imageId,
			videoId: patch.video ? video : undefined,
			link: patch.link,
		},
		assistant,
	);
	return topicId;
}

async function read(topicId: string) {
	const [item] = (await service.topic(topicId, owner)).publications;
	if (!item) throw new Error("Empty topic");
	return item;
}

async function approve(topicId: string, through = service) {
	const { id, revision } = await read(topicId);
	await through.approve({ items: [{ id, revision }] }, owner);
	return id;
}

async function due(topicId: string, minutesAgo = 1) {
	const { id } = await read(topicId);
	await db.publication.update({
		where: { id },
		data: { plannedAt: new Date(Date.now() - minutesAgo * MINUTE) },
	});
}

async function ready(channel: Channel, patch: Patch = {}) {
	const topicId = await draft(channel, patch);
	await approve(topicId);
	await due(topicId);
	return topicId;
}

async function tick(times = 1) {
	for (let index = 0; index < times; index += 1) {
		await db.publicationDelivery.updateMany({
			where: { publication: { topicId: { in: topicIds } } },
			data: { nextAttemptAt: null, leaseUntil: null },
		});
		await delivery.run();
	}
}

const stored = (topicId: string) =>
	db.publicationDelivery.findFirst({ where: { publication: { topicId } } });

async function clearTopics() {
	await db.publicationTopic.deleteMany({ where: { id: { in: topicIds } } });
	topicIds.length = 0;
}

beforeAll(async () => {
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
	await db.user.upsert({
		where: { id: ownerId },
		create: {
			id: ownerId,
			name: "owner",
			email: `${ownerId}@publications.test`,
			emailVerified: true,
			members: {
				create: {
					id: `m-${ownerId}`,
					organizationId: WORKSPACE_ID,
					role: "owner",
					createdAt: new Date(),
				},
			},
		},
		update: {},
	});
	jpeg = (await service.uploadImage({ mediaType: "image/jpeg", content: JPEG }))
		.id;
	video = (await service.uploadVideo(MP4)).id;
	fileIds.push(jpeg, video);
});

beforeEach(async () => {
	await clearTopics();
	meta.reset();
});

afterAll(async () => {
	meta.stop();
	await clearTopics();
	await db.publicationImage.deleteMany({ where: { id: { in: fileIds } } });
	await db.member.deleteMany({ where: { userId: ownerId } });
	await db.user.deleteMany({ where: { id: ownerId } });
	if (createdWorkspace) {
		await db.organization.delete({ where: { id: WORKSPACE_ID } });
	}
});

describe("publishing approved posts", () => {
	it("publishes a Facebook post once and records the link", async () => {
		const topicId = await ready("FACEBOOK");
		await tick(3);

		const item = await read(topicId);
		expect(item.status).toBe("PUBLISHED");
		expect(item.delivery).toMatchObject({ state: "sent", error: null });
		expect(item.delivery?.permalink).toContain("https://www.facebook.com/");
		expect(item.events.at(-1)?.kind).toBe("DELIVERED");
		expect(meta.posts).toHaveLength(1);
	});

	it("publishes a photo, a reel and a story through Instagram", async () => {
		const photo = await ready("INSTAGRAM");
		const reel = await ready("INSTAGRAM", { video: true });
		const story = await ready("STORY", { video: true });
		await tick(3);

		for (const topicId of [photo, reel, story]) {
			expect((await read(topicId)).status).toBe("PUBLISHED");
		}
		const kinds = [...meta.containers.values()].map(
			({ fields }) => fields.media_type ?? "IMAGE",
		);
		expect(kinds.sort()).toEqual(["IMAGE", "REELS", "STORIES"]);
		expect(meta.posts).toHaveLength(3);
	});

	it("prepares the file early but waits for the hour", async () => {
		const topicId = await draft("INSTAGRAM");
		await approve(topicId);
		await due(topicId, -5);
		await tick(3);

		expect((await stored(topicId))?.state).toBe("READY");
		expect(meta.posts).toHaveLength(0);
		await due(topicId);
		await tick();
		expect(meta.posts).toHaveLength(1);
	});

	it("waits until Facebook has processed a video", async () => {
		const topicId = await ready("FACEBOOK", { video: true });
		meta.videoStatus = "processing";
		await tick(3);
		expect((await read(topicId)).delivery?.state).toBe("sending");

		meta.videoStatus = "ready";
		await tick();
		expect((await read(topicId)).status).toBe("PUBLISHED");
		expect(meta.posts).toHaveLength(1);
	});

	it("puts the link under an Instagram post and says when it could not", async () => {
		const link = "https://workshift.pl/blog/spec";
		const good = await ready("INSTAGRAM", { link });
		await db.publicationDelivery.updateMany({
			where: { publication: { topicId: good } },
			data: { state: "READY", containerId: "container-good" },
		});
		await tick();
		expect(meta.comments[0]?.message).toBe(`Cały wpis 👉 ${link}`);

		const bad = await ready("INSTAGRAM", { link });
		await db.publicationDelivery.updateMany({
			where: { publication: { topicId: bad } },
			data: { state: "READY", containerId: "container-bad" },
		});
		meta.commentFault = true;
		await tick(2);
		const item = await read(bad);
		expect(item.status).toBe("PUBLISHED");
		expect(item.delivery?.note).toContain("komentarza z linkiem");
	});
});

describe("a slow answer from Meta", () => {
	const late = DELIVERY.run.budgetMs + 1000;

	it("starts no further call once the run is out of time and resumes later", async () => {
		const topicId = await ready("INSTAGRAM");
		meta.stall = { on: PAGE_ID, ms: late };
		await delivery.run();
		expect(meta.calls).toEqual([`GET /${PAGE_ID}`]);
		expect(await stored(topicId)).toMatchObject({
			state: "WAITING",
			leaseUntil: null,
			error: null,
		});

		meta.reset();
		await tick();
		expect((await read(topicId)).status).toBe("PUBLISHED");
	});

	it("says so when there was no time left for the link comment", async () => {
		const topicId = await ready("INSTAGRAM", {
			link: "https://workshift.pl/blog/spec",
		});
		await db.publicationDelivery.updateMany({
			where: { publication: { topicId } },
			data: { state: "READY", containerId: "container-slow" },
		});
		meta.stall = { on: "media_publish", ms: late };
		await tick();
		const item = await read(topicId);
		expect(item.status).toBe("PUBLISHED");
		expect(item.delivery?.note).toContain("komentarza z linkiem");
		expect(meta.comments).toHaveLength(0);
	});
});

describe("never twice", () => {
	for (const channel of ["FACEBOOK", "INSTAGRAM", "STORY"] as const) {
		it(`finds a ${channel} post whose answer was lost`, async () => {
			const topicId = await ready(channel);
			meta.publishFault = "lost-after";
			await tick();
			expect((await read(topicId)).delivery?.state).toBe("sending");

			await tick(4);
			expect((await read(topicId)).status).toBe("PUBLISHED");
			expect(meta.posts).toHaveLength(1);
		});
	}

	it("stops and asks when it cannot tell whether a post went out", async () => {
		const topicId = await ready("FACEBOOK");
		meta.publishFault = "lost-before";
		await tick(8);

		const item = await read(topicId);
		expect(item.delivery).toMatchObject({ state: "failed", uncertain: true });
		const publishes = meta.calls.filter((call) => call.endsWith("/photos"));
		expect(publishes).toHaveLength(1);
	});

	async function unknown() {
		const topicId = await ready("FACEBOOK");
		meta.publishFault = "lost-before";
		await tick(8);
		meta.publishFault = "none";
		return topicId;
	}

	const move = async (topicId: string, day: string | null) => {
		const { id } = await read(topicId);
		await service.plan({ items: [{ id, day }] }, owner);
	};

	it("remembers the doubt through a new date, a withdrawal and an edit", async () => {
		const topicId = await unknown();
		const doubt = async () => (await read(topicId)).delivery?.uncertain;

		await move(topicId, addDays(today(), 4));
		expect((await read(topicId)).delivery?.state).toBe("waiting");
		expect(await doubt()).toBe(true);
		await move(topicId, null);
		expect((await read(topicId)).delivery?.state).toBe("failed");
		expect(await doubt()).toBe(true);
		await service.withdraw([(await read(topicId)).id], owner);
		expect(await doubt()).toBe(true);
		const { id, revision } = await read(topicId);
		await service.update({ id, revision, text: "Changed" }, assistant);
		await move(topicId, addDays(today(), 5));
		expect(await doubt()).toBe(true);
		await tick(2);
		expect(meta.posts).toHaveLength(0);
		await approve(topicId);
		expect(await doubt()).toBe(true);
	});

	it("keeps the doubt when the next try is refused and drops it once sent", async () => {
		const topicId = await unknown();
		const { id } = await read(topicId);
		meta.publishFault = "rejected";
		await service.retry(id, owner);
		await tick();
		expect((await read(topicId)).delivery).toMatchObject({
			state: "failed",
			uncertain: true,
		});
		meta.publishFault = "none";
		await service.retry(id, owner);
		await tick();
		const item = await read(topicId);
		expect(item.status).toBe("PUBLISHED");
		expect(item.delivery?.uncertain).toBe(false);
	});

	it("lets the owner mark a withdrawn post that is already out", async () => {
		const topicId = await unknown();
		const { id } = await read(topicId);
		await service.withdraw([id], owner);
		await move(topicId, addDays(today(), 5));
		await service.markPublished(id, owner);
		await tick(2);
		const item = await read(topicId);
		expect(item.status).toBe("PUBLISHED");
		expect(item.day).toBe(today());
		expect(meta.posts).toHaveLength(0);
	});

	it("sends once when two runs overlap", async () => {
		await ready("FACEBOOK");
		meta.delayMs = 40;
		await Promise.all([delivery.run(), delivery.run(), delivery.run()]);
		expect(meta.posts).toHaveLength(1);
	});
});

describe("only what was approved", () => {
	it("does not send after the approval is withdrawn or the text changes", async () => {
		const withdrawn = await ready("FACEBOOK");
		await service.withdraw([(await read(withdrawn)).id], owner);
		const edited = await ready("FACEBOOK");
		const { id, revision } = await read(edited);
		await service.update({ id, revision, text: "Changed" }, assistant);
		await tick(3);

		expect(meta.posts).toHaveLength(0);
		expect((await read(edited)).status).toBe("REVIEW");
		expect(await stored(withdrawn)).toBeNull();
	});

	it("does not send approvals given before publishing was turned on", async () => {
		const topicId = await draft("FACEBOOK");
		await approve(topicId, planOnly);
		await due(topicId);
		await tick(2);

		expect(meta.posts).toHaveLength(0);
		expect((await read(topicId)).delivery).toBeNull();
	});

	it("follows a new date and cannot be changed while sending", async () => {
		const topicId = await draft("FACEBOOK");
		const id = await approve(topicId);
		await service.plan(
			{ items: [{ id, day: addDays(today(), 5), time: "12:00" }] },
			owner,
		);
		const moved = await stored(topicId);
		expect(moved?.revision).toBe((await read(topicId)).revision);
		await due(topicId);
		meta.publishFault = "lost-before";
		await tick();
		await expect(service.withdraw([id], owner)).rejects.toThrow(
			"właśnie się publikuje",
		);
	});

	it("does not publish before the linked page exists", async () => {
		const topicId = await ready("FACEBOOK", {
			link: "http://127.0.0.1/blog/spec",
		});
		await tick(2);
		const item = await read(topicId);
		expect(item.delivery?.state).toBe("waiting");
		expect(item.delivery?.error).toContain("Strona z linku");
		expect(meta.posts).toHaveLength(0);
	});

	it("refuses files Meta does not take", async () => {
		const png = await service.uploadImage({
			mediaType: "image/png",
			content: PNG,
		});
		fileIds.push(png.id);
		const topicId = await draft("INSTAGRAM", { imageId: png.id });
		expect((await read(topicId)).gaps).toHaveLength(1);
		await expect(approve(topicId)).rejects.toThrow("JPG");
		await expect(service.uploadVideo(JPEG)).rejects.toThrow("MP4");
	});

	it("leaves a post it handles alone during an import", async () => {
		const topicId = await ready("FACEBOOK");
		await tick(2);
		const { slug, title } = await service.topic(topicId, owner);
		const result = await new PublicationsImportService(db).run(
			importInput.parse({
				topics: [
					{
						slug,
						title,
						publications: [
							{
								channel: "FACEBOOK",
								status: "SCHEDULED",
								day: today(),
								externalId: "other",
							},
						],
					},
				],
			}),
			assistant,
		);
		expect(result.unchanged).toBe(1);
		expect((await read(topicId)).status).toBe("PUBLISHED");
	});
});

describe("when it does not go out", () => {
	it("shows the reason, counts it and sends again on request", async () => {
		const topicId = await ready("FACEBOOK");
		meta.publishFault = "rejected";
		const before = (await service.reviewCount()).failed;
		await tick(2);
		const item = await read(topicId);
		expect(item.delivery).toMatchObject({ state: "failed", uncertain: false });
		expect(item.delivery?.error).toContain("Invalid parameter");
		expect((await service.reviewCount()).failed).toBe(before + 1);

		await expect(service.retry(item.id, assistant)).rejects.toThrow();
		meta.publishFault = "none";
		await service.retry(item.id, owner);
		await tick();
		expect((await read(topicId)).status).toBe("PUBLISHED");
		expect(meta.posts).toHaveLength(1);
	});

	it("gives up two hours after the date and says so without the scheduler", async () => {
		const topicId = await ready("FACEBOOK");
		await due(topicId, 121);
		expect((await read(topicId)).delivery?.state).toBe("failed");
		await tick();
		expect((await stored(topicId))?.state).toBe("FAILED");
		expect(meta.posts).toHaveLength(0);
	});

	it("names a rejected access key", async () => {
		const topicId = await ready("INSTAGRAM");
		meta.tokenFault = true;
		await tick();
		expect((await read(topicId)).delivery?.error).toContain("Klucz do Mety");
	});

	it("lets the owner mark a post found on the profile", async () => {
		const topicId = await ready("FACEBOOK");
		meta.publishFault = "rejected";
		await tick(2);
		await service.markPublished((await read(topicId)).id, owner);
		await tick();
		expect((await read(topicId)).status).toBe("PUBLISHED");
		expect(meta.posts).toHaveLength(0);
	});
});

describe("files", () => {
	it("are public only while the post goes out", async () => {
		const topicId = await ready("FACEBOOK");
		const token = (await stored(topicId))?.fileToken ?? "";
		expect((await delivery.file(token, "image")).mediaType).toBe("image/jpeg");
		await expect(delivery.file(token, "video")).rejects.toThrow();
		await tick(2);
		await expect(delivery.file(token, "image")).rejects.toThrow();
	});

	it("answer a byte range and ignore one that ends before it starts", async () => {
		const topicId = await ready("FACEBOOK");
		const token = (await stored(topicId))?.fileToken ?? "";
		const module = await Test.createTestingModule({
			controllers: [PublicationsController],
			providers: [
				{ provide: PublicationsService, useValue: service },
				{ provide: PublicationsDeliveryService, useValue: delivery },
			],
		}).compile();
		const app = module.createNestApplication();
		await app.init();
		const file = `/api/publications/files/${token}/image`;
		const size = Buffer.from(JPEG, "base64").byteLength;

		const part = await request(app.getHttpServer())
			.get(file)
			.set("Range", "bytes=2-5");
		expect(part.status).toBe(206);
		expect(part.headers["content-range"]).toBe(`bytes 2-5/${size}`);
		expect(part.headers["content-length"]).toBe("4");

		const reversed = await request(app.getHttpServer())
			.get(file)
			.set("Range", "bytes=5-2");
		expect(reversed.status).toBe(200);
		expect(reversed.headers["content-length"]).toBe(size.toString());
		await app.close();
	});

	it("does not repeat a link already in the text", () => {
		const link = "https://workshift.pl/blog/spec";
		expect(facebookText(`See ${link}`, link)).toBe(`See ${link}`);
		expect(facebookText("See", link)).toContain(`Cały wpis 👉 ${link}`);
	});
});
