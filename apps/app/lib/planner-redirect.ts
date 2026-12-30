import type { NextConfig } from "next";

type Redirects = Awaited<ReturnType<NonNullable<NextConfig["redirects"]>>>;

const PLANNER_HOST = "planer\\..+";

export function plannerRedirects(appUrl: string | undefined): Redirects {
	const [canonical = ""] = (appUrl ?? "").split(",");
	if (!URL.canParse(canonical.trim())) return [];

	return [
		{
			source: "/:path*",
			has: [{ type: "host", value: PLANNER_HOST }],
			destination: new URL("/publications", canonical.trim()).toString(),
			permanent: false,
		},
	];
}
