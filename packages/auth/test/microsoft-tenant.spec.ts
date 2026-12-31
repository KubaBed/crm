import { describe, expect, it } from "bun:test";
import { requireOwnMicrosoftTenant } from "../src/microsoft-tenant";

describe("requireOwnMicrosoftTenant", () => {
	it("keeps a tenant GUID", () => {
		expect(
			requireOwnMicrosoftTenant(" 8f2c1c7e-0b1d-4a55-9c1e-2f6f1f0f9a10 "),
		).toBe("8f2c1c7e-0b1d-4a55-9c1e-2f6f1f0f9a10");
	});

	it("refuses to start without a tenant", () => {
		expect(() => requireOwnMicrosoftTenant(undefined)).toThrow(
			"MICROSOFT_TENANT_ID",
		);
		expect(() => requireOwnMicrosoftTenant("  ")).toThrow(
			"MICROSOFT_TENANT_ID",
		);
	});

	it("refuses the tenants any organization can sign in through", () => {
		for (const shared of ["common", "organizations", "consumers", "Common"]) {
			expect(() => requireOwnMicrosoftTenant(shared)).toThrow(
				"MICROSOFT_TENANT_ID",
			);
		}
	});
});
