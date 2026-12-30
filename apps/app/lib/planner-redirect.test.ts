import { describe, expect, it } from "bun:test";
import { plannerRedirects } from "./planner-redirect";

describe("plannerRedirects", () => {
	it("sends the planner host to publications on the first app origin", () => {
		expect(
			plannerRedirects("https://crm.example.com, https://old.example.com"),
		).toEqual([
			{
				source: "/:path*",
				has: [{ type: "host", value: "planer\\..+" }],
				destination: "https://crm.example.com/publications",
				permanent: false,
			},
		]);
	});

	it("adds nothing without an app address", () => {
		expect(plannerRedirects(undefined)).toEqual([]);
		expect(plannerRedirects("")).toEqual([]);
	});
});
