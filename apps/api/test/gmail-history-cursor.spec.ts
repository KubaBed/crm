import { describe, expect, it } from "bun:test";
import {
	GoogleSyncStatus,
	type MailboxSyncModel as MailboxSync,
} from "@crm/db";
import type { GmailClient } from "../src/google/gmail.client";
import { GmailSyncService } from "../src/google/gmail-sync.service";
import type { IncomingMessage } from "../src/mailbox/thread-writer.service";

// 200 messages after the cursor, none from a known company or contact, then
// one from a client. Before the fix the cursor never moved: the rejected
// messages were never stored, so every tick re-read the same first 120.
const NOISE = 200;

function message(id: string, from: string) {
	return {
		id,
		internalDate: String(Date.UTC(2026, 11, 10)),
		payload: {
			mimeType: "text/plain",
			headers: [
				{ name: "Message-ID", value: `<${id}@mail>` },
				{ name: "From", value: from },
				{ name: "To", value: "jakub@workshift.pl" },
				{ name: "Subject", value: id },
			],
			body: { data: Buffer.from("hi").toString("base64url") },
		},
	};
}

function setup() {
	const ids = [
		...Array.from({ length: NOISE }, (_, i) => `noise-${i}`),
		"client-1",
	];
	const stored = new Set<string>();
	let cursor = "1000";

	const gmail = {
		profile: async () => ({
			outcome: "ok",
			data: { emailAddress: "jakub@workshift.pl", historyId: "9999" },
		}),
		listHistory: async (_: string, opts: { startHistoryId: string }) => {
			const start = Number(opts.startHistoryId);
			const history = ids
				.map((id, i) => ({
					id: String(1001 + i),
					messagesAdded: [{ message: { id } }],
				}))
				.filter((entry) => Number(entry.id) > start);
			return { outcome: "ok", data: { history, historyId: "9999" } };
		},
		getMessage: async (_: string, id: string) => ({
			outcome: "ok",
			data: message(
				id,
				id.startsWith("client") ? "klient@firma.pl" : "news@spam.pl",
			),
		}),
	} as unknown as GmailClient;

	const db = {
		emailMessage: {
			findMany: async ({
				where,
			}: {
				where: { gmailMessageId: { in: string[] } };
			}) =>
				where.gmailMessageId.in
					.filter((id) => stored.has(id))
					.map((gmailMessageId) => ({ gmailMessageId })),
		},
	};

	const state = {
		markRunning: async () => {},
		settle: async (_: string, update: { cursor?: string | null }) => {
			if (update.cursor) cursor = update.cursor;
		},
		clearCursor: async () => {},
		markFailed: async () => {},
		markNeedsReconnect: async () => {},
		markRateLimited: async () => {},
	};

	const threads = {
		context: async () => ({}),
		store: async (
			_row: MailboxSync,
			_options: { mailbox: string; origin: string },
			parsed: IncomingMessage,
		) => {
			if (parsed.from.email !== "klient@firma.pl") return false;
			if (parsed.gmailMessageId) stored.add(parsed.gmailMessageId);
			return true;
		},
	};

	const tokens = {
		accessTokenFor: async () => ({ outcome: "ok", accessToken: "t" }),
	};

	const service = new GmailSyncService(
		db as never,
		gmail,
		tokens as never,
		state as never,
		threads as never,
	);

	const row = () =>
		({
			id: "gmail-row",
			userId: "u",
			source: "gmail",
			status: GoogleSyncStatus.RUNNING,
			cursor,
			autoCreate: false,
		}) as unknown as MailboxSync;

	return { service, row, stored, cursor: () => cursor };
}

describe("Gmail history cursor", () => {
	it("moves past messages the matcher rejects and reaches new client mail", async () => {
		const { service, row, stored, cursor } = setup();

		for (let tick = 0; tick < 3; tick += 1) {
			await service.sync(row());
		}

		expect(stored.has("client-1")).toBe(true);
		expect(cursor()).toBe("9999");
	});

	it("stops the cursor before messages it could not read yet", async () => {
		const { service, row, cursor } = setup();

		await service.sync(row());

		// 120 handled in the first tick: cursor sits on the 120th record.
		expect(cursor()).toBe(String(1000 + 120));
	});
});
