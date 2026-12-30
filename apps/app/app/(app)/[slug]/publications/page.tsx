import { zonedDay } from "@crm/ui/lib/format";
import type { Metadata } from "next";
import { createLoader } from "nuqs/server";
import { Suspense } from "react";
import { PageShell, PageShellLoading } from "@/components/page-shell";
import { requireSession } from "@/lib/session";
import { HydrateClient } from "@/lib/trpc/hydrate";
import { getServerQueryClient, getServerTrpc } from "@/lib/trpc/server";
import { boardRange, publicationParsers } from "./publications-params";
import { PublicationsView } from "./publications-view";

const loadParams = createLoader(publicationParsers);

export const metadata: Metadata = {
	title: "Publikacje",
};

export default function PublicationsPage({
	searchParams,
}: PageProps<"/[slug]/publications">) {
	return (
		<PageShell className="max-w-none gap-4 lg:min-h-0">
			<Suspense fallback={<PageShellLoading />}>
				<Publications searchParams={searchParams} />
			</Suspense>
		</PageShell>
	);
}

async function Publications({
	searchParams,
}: Pick<PageProps<"/[slug]/publications">, "searchParams">) {
	const [, params] = await Promise.all([
		requireSession(),
		loadParams(searchParams),
	]);

	const trpc = getServerTrpc();
	const queryClient = getServerQueryClient();
	await Promise.all([
		queryClient.prefetchQuery(
			trpc.publications.board.queryOptions(
				boardRange(
					params.layout ?? "calendar",
					params.from,
					zonedDay(new Date()),
				),
			),
		),
		...(params.topic
			? [
					queryClient.prefetchQuery(
						trpc.publications.topic.queryOptions({ id: params.topic }),
					),
				]
			: []),
	]);

	return (
		<HydrateClient>
			<PublicationsView />
		</HydrateClient>
	);
}
