import { afterAll, beforeAll, describe, expect, it, spyOn } from "bun:test";
import type { INestApplication } from "@nestjs/common";
import { Test, type TestingModule } from "@nestjs/testing";
import request from "supertest";

const fallback = (key: string, value: string) => {
	if (!process.env[key]) {
		process.env[key] = value;
	}
};

fallback(
	"DATABASE_URL",
	"postgresql://postgres:postgres@localhost:5432/crm?schema=public",
);
fallback("BETTER_AUTH_SECRET", "test-secret-at-least-32-characters-long");
fallback("API_URL", "http://localhost:3001");
fallback("ALLOWED_SIGN_IN", "example.com");
fallback("GOOGLE_CLIENT_ID", "test-google-client-id");
fallback("GOOGLE_CLIENT_SECRET", "test-google-client-secret");

describe("Auth (e2e)", () => {
	let app: INestApplication;

	beforeAll(async () => {
		const { AppModule } = await import("../src/app.module");

		const moduleFixture: TestingModule = await Test.createTestingModule({
			imports: [AppModule],
		}).compile();

		app = moduleFixture.createNestApplication({ bodyParser: false });
		await app.init();
	});

	afterAll(async () => {
		await app.close();
	});

	it("rejects an unauthenticated request to a guarded route", async () => {
		await request(app.getHttpServer()).get("/auth/me").expect(401);
	});

	it("allows an unauthenticated request to an optional-auth route", async () => {
		const response = await request(app.getHttpServer())
			.get("/auth/session")
			.expect(200);

		expect(response.body).toEqual({ authenticated: false, user: null });
	});

	it("mounts the Better Auth handler", async () => {
		const response = await request(app.getHttpServer()).get("/api/auth/ok");

		expect(response.status).not.toBe(404);
	});

	it("lets the sign-in page read what it may offer", async () => {
		const response = await request(app.getHttpServer())
			.get("/api/trpc/sso.signInOptions")
			.expect(200);

		const microsoftConfigured = Boolean(
			process.env.MICROSOFT_CLIENT_ID && process.env.MICROSOFT_CLIENT_SECRET,
		);

		expect(response.body.result.data).toEqual({
			google: true,
			microsoft: microsoftConfigured,
			providers: [],
		});
	});

	it("keeps the SSO configuration itself behind the session", async () => {
		const response = await request(app.getHttpServer()).get(
			"/api/trpc/sso.settings",
		);

		expect(response.status).toBe(401);
	});

	describe("a session whose address is not on the allow-list", () => {
		const signedInAs = async (email: string) => {
			const { auth } = await import("@crm/auth");
			const session = {
				user: { id: "user-1", email },
				session: { id: "session-1", expiresAt: new Date(Date.now() + 60_000) },
			};

			return spyOn(auth.api, "getSession").mockResolvedValue(session as never);
		};

		const withAllowList = async (value: string, fn: () => Promise<void>) => {
			const previous = process.env.ALLOWED_SIGN_IN;
			process.env.ALLOWED_SIGN_IN = value;

			try {
				await fn();
			} finally {
				process.env.ALLOWED_SIGN_IN = previous;
			}
		};

		it("is refused on every route the library guard protects", async () => {
			const spy = await signedInAs("stranger@elsewhere.test");

			try {
				await withAllowList("example.com", async () => {
					for (const path of [
						"/auth/me",
						"/api/conversations/attachments/attachment-1",
						"/api/publications/images/image-1",
					]) {
						await request(app.getHttpServer()).get(path).expect(401);
					}
				});
			} finally {
				spy.mockRestore();
			}
		});

		it("reads as signed out on the optional-auth route", async () => {
			const spy = await signedInAs("stranger@elsewhere.test");

			try {
				await withAllowList("example.com", async () => {
					const response = await request(app.getHttpServer())
						.get("/auth/session")
						.expect(200);

					expect(response.body).toEqual({ authenticated: false, user: null });
				});
			} finally {
				spy.mockRestore();
			}
		});

		it("still admits a session whose address is on it", async () => {
			const spy = await signedInAs("lewis@example.com");

			try {
				await withAllowList("example.com", async () => {
					const response = await request(app.getHttpServer())
						.get("/auth/session")
						.expect(200);

					expect(response.body).toMatchObject({
						authenticated: true,
						user: { id: "user-1", email: "lewis@example.com" },
					});
				});
			} finally {
				spy.mockRestore();
			}
		});
	});
});
