import { afterAll, beforeEach, describe, expect, it } from "bun:test";
import {
	type Db,
	db,
	GoogleSyncStatus,
	type MailboxSyncModel as MailboxSync,
} from "@crm/db";
import type { ActivityStampService } from "../src/crm/activity-stamp.service";
import { GoogleConnectionService } from "../src/google/google-connection.service";
import {
	CALENDAR_SCOPE,
	GMAIL_SCOPE,
	GOOGLE_PROVIDER_ID,
	OUTLOOK_MAIL_SCOPE,
} from "../src/mailbox/mailbox.constants";
import type { MailboxMatchService } from "../src/mailbox/mailbox-match.service";
import { MailboxTokenService } from "../src/mailbox/mailbox-token.service";
import { SyncStateService } from "../src/mailbox/sync-state.service";
import { MicrosoftConnectionService } from "../src/microsoft/microsoft-connection.service";

const userId = "rep";
const markedAt = new Date("2026-12-01T08:00:00Z");
const before = new Date("2026-11-30T08:00:00Z");
const after = new Date("2026-12-07T08:00:00Z");

class FakeTokens {
	scopes = new Set<string>();
	renewedAt: Date | null = null;

	async grantedScopes(): Promise<Set<string>> {
		return this.scopes;
	}

	async credentialsUpdatedAt(): Promise<Date | null> {
		return this.renewedAt;
	}
}

class FakeState {
	readonly rows = new Map<string, MailboxSync>();

	add(source: string, overrides: Partial<MailboxSync> = {}): void {
		this.rows.set(source, {
			id: source,
			userId,
			source,
			status: GoogleSyncStatus.NEEDS_RECONNECT,
			cursor: "cursor",
			lastSyncedAt: before,
			lastError: "Google would not refresh the access token.",
			retryAfter: null,
			autoCreate: true,
			createdAt: before,
			updatedAt: markedAt,
			...overrides,
		} as MailboxSync);
	}

	async listForUser(
		_userId: string,
		sources: readonly string[],
	): Promise<MailboxSync[]> {
		return [...this.rows.values()].filter((row) =>
			sources.includes(row.source),
		);
	}

	async ensure(
		_userId: string,
		source: string,
		options: { autoCreate: boolean },
	): Promise<void> {
		this.add(source, {
			status: GoogleSyncStatus.IDLE,
			cursor: null,
			lastSyncedAt: null,
			lastError: null,
			autoCreate: options.autoCreate,
		});
	}

	async resume(id: string): Promise<void> {
		const row = this.rows.get(id);
		if (!row || row.status !== GoogleSyncStatus.NEEDS_RECONNECT) return;

		this.rows.set(id, {
			...row,
			status: GoogleSyncStatus.IDLE,
			lastError: null,
			retryAfter: null,
		});
	}
}

let tokens: FakeTokens;
let state: FakeState;

function google(): GoogleConnectionService {
	return new GoogleConnectionService(
		{} as unknown as Db,
		tokens as unknown as MailboxTokenService,
		state as unknown as SyncStateService,
		{} as unknown as MailboxMatchService,
		{} as unknown as ActivityStampService,
	);
}

function microsoft(): MicrosoftConnectionService {
	return new MicrosoftConnectionService(
		{} as unknown as Db,
		tokens as unknown as MailboxTokenService,
		state as unknown as SyncStateService,
		{} as unknown as ActivityStampService,
	);
}

beforeEach(() => {
	tokens = new FakeTokens();
	state = new FakeState();
});

describe("Google sources resume after a reconnect", () => {
	it("returns a stopped source to IDLE when the credentials are newer", async () => {
		tokens.scopes = new Set([GMAIL_SCOPE, CALENDAR_SCOPE]);
		tokens.renewedAt = after;
		state.add("gmail");
		state.add("calendar");

		await google().onConnected(userId);

		expect(state.rows.get("gmail")?.status).toBe(GoogleSyncStatus.IDLE);
		expect(state.rows.get("gmail")?.lastError).toBeNull();
		expect(state.rows.get("calendar")?.status).toBe(GoogleSyncStatus.IDLE);
	});

	it("keeps the cursor and the autoCreate choice", async () => {
		tokens.scopes = new Set([GMAIL_SCOPE]);
		tokens.renewedAt = after;
		state.add("gmail");

		await google().onConnected(userId);

		expect(state.rows.get("gmail")?.cursor).toBe("cursor");
		expect(state.rows.get("gmail")?.autoCreate).toBe(true);
	});

	it("leaves a stopped source alone when the credentials are not newer", async () => {
		tokens.scopes = new Set([GMAIL_SCOPE]);
		tokens.renewedAt = before;
		state.add("gmail");

		await google().onConnected(userId);

		expect(state.rows.get("gmail")?.status).toBe(
			GoogleSyncStatus.NEEDS_RECONNECT,
		);
	});

	it("leaves a stopped source alone when no refresh token is stored", async () => {
		tokens.scopes = new Set([GMAIL_SCOPE]);
		tokens.renewedAt = null;
		state.add("gmail");

		await google().onConnected(userId);

		expect(state.rows.get("gmail")?.status).toBe(
			GoogleSyncStatus.NEEDS_RECONNECT,
		);
	});

	it("leaves a stopped source alone when its scope is not granted", async () => {
		tokens.scopes = new Set([GMAIL_SCOPE]);
		tokens.renewedAt = after;
		state.add("gmail");
		state.add("calendar");

		await google().onConnected(userId);

		expect(state.rows.get("gmail")?.status).toBe(GoogleSyncStatus.IDLE);
		expect(state.rows.get("calendar")?.status).toBe(
			GoogleSyncStatus.NEEDS_RECONNECT,
		);
	});

	it("does not touch a failed source", async () => {
		tokens.scopes = new Set([GMAIL_SCOPE]);
		tokens.renewedAt = after;
		state.add("gmail", { status: GoogleSyncStatus.FAILED, lastError: "boom" });

		await google().onConnected(userId);

		expect(state.rows.get("gmail")?.status).toBe(GoogleSyncStatus.FAILED);
		expect(state.rows.get("gmail")?.lastError).toBe("boom");
	});

	it("still creates the row for a newly granted source", async () => {
		tokens.scopes = new Set([GMAIL_SCOPE, CALENDAR_SCOPE]);
		state.add("gmail", { status: GoogleSyncStatus.IDLE });

		await google().onConnected(userId);

		expect(state.rows.get("calendar")?.status).toBe(GoogleSyncStatus.IDLE);
		expect(state.rows.get("calendar")?.autoCreate).toBe(true);
	});
});

describe("Microsoft sources resume after a reconnect", () => {
	it("returns a stopped source to IDLE when the credentials are newer", async () => {
		tokens.scopes = new Set([OUTLOOK_MAIL_SCOPE]);
		tokens.renewedAt = after;
		state.add("outlook");

		await microsoft().onConnected(userId);

		expect(state.rows.get("outlook")?.status).toBe(GoogleSyncStatus.IDLE);
		expect(state.rows.get("outlook")?.cursor).toBe("cursor");
	});

	it("leaves a stopped source alone when the credentials are not newer", async () => {
		tokens.scopes = new Set([OUTLOOK_MAIL_SCOPE]);
		tokens.renewedAt = before;
		state.add("outlook");

		await microsoft().onConnected(userId);

		expect(state.rows.get("outlook")?.status).toBe(
			GoogleSyncStatus.NEEDS_RECONNECT,
		);
	});
});

describe("a real reconnect puts the mailbox back on the tick", () => {
	const suffix = process.env.TEST_RUN_ID ?? "mailbox-reconnect-spec";
	const rep = `reconnect-rep-${suffix}`;
	const accountId = `reconnect-goog-${suffix}`;

	const realState = new SyncStateService(db);
	const service = new GoogleConnectionService(
		db,
		new MailboxTokenService(db),
		realState,
		{} as unknown as MailboxMatchService,
		{} as unknown as ActivityStampService,
	);

	async function clean(): Promise<void> {
		await db.mailboxSync.deleteMany({ where: { userId: rep } });
		await db.account.deleteMany({ where: { userId: rep } });
		await db.user.deleteMany({ where: { id: rep } });
	}

	async function dueSources(): Promise<string[]> {
		const due = await realState.due(new Date());
		return due.filter((row) => row.userId === rep).map((row) => row.source);
	}

	beforeEach(async () => {
		await clean();
		await db.user.create({
			data: { id: rep, name: rep, email: `${rep}@reconnect.test` },
		});
		await db.account.create({
			data: {
				id: accountId,
				accountId: `${accountId}-sub`,
				providerId: GOOGLE_PROVIDER_ID,
				userId: rep,
				refreshToken: "expired",
				scope: `openid ${GMAIL_SCOPE}`,
			},
		});

		await Bun.sleep(5);
		const row = await realState.ensure(rep, "gmail", { autoCreate: false });
		await realState.markNeedsReconnect(row.id, "Token refresh failed.");
	});

	afterAll(clean);

	it("stays off the tick while the stored credentials are the old ones", async () => {
		await service.onConnected(rep);

		expect(await dueSources()).toEqual([]);
		expect((await realState.get(rep, "gmail"))?.status).toBe(
			GoogleSyncStatus.NEEDS_RECONNECT,
		);
	});

	it("is due again after the account receives new credentials", async () => {
		await Bun.sleep(5);
		await db.account.update({
			where: { id: accountId },
			data: { refreshToken: "fresh" },
		});

		await service.onConnected(rep);

		const row = await realState.get(rep, "gmail");
		expect(row?.status).toBe(GoogleSyncStatus.IDLE);
		expect(row?.lastError).toBeNull();
		expect(await dueSources()).toEqual(["gmail"]);
	});
});
