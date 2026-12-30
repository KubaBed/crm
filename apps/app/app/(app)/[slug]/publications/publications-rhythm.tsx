"use client";

import { Button } from "@crm/ui/components/button";
import { Spinner } from "@crm/ui/components/spinner";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@crm/ui/components/tooltip";
import { cn } from "@crm/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import {
	CHANNEL_LABEL,
	CHANNELS,
	type Channel,
	monthName,
	shortDay,
} from "@/lib/publications";
import { useTRPC } from "@/lib/trpc/client";
import type { PublicationActions } from "./use-publication-actions";

const LEVELS = [
	"bg-foreground/5",
	"bg-primary/40",
	"bg-primary",
	"bg-[color-mix(in_oklch,var(--primary),black_45%)] text-white",
] as const;
const PLANNED = "border border-ring border-dashed";

export function PublicationsRhythm({
	actions,
	onOpen,
}: {
	actions: PublicationActions;
	onOpen: (topicId: string, channel: Channel) => void;
}) {
	const trpc = useTRPC();
	const scroller = useRef<HTMLDivElement>(null);
	const { data } = useQuery(trpc.publications.rhythm.queryOptions());

	useEffect(() => {
		if (data)
			scroller.current?.scrollTo({ left: scroller.current.scrollWidth });
	}, [data]);

	if (!data) {
		return (
			<div className="flex flex-1 justify-center py-12">
				<Spinner />
			</div>
		);
	}

	const past = data.weeks.filter((week) => week.start <= data.today);
	const quiet = past.filter((week) =>
		week.cells.every((cell) => cell.published === 0),
	).length;

	return (
		<div className="relative flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto rounded-lg border bg-card p-4">
			<section className="flex flex-col gap-3">
				<div className="flex flex-col gap-1">
					<h2 className="font-medium text-base">
						{quiet
							? `W ${quiet} z ${past.length} ostatnich tygodni nic nie wyszło`
							: `W każdym z ${past.length} ostatnich tygodni coś wyszło`}
					</h2>
					<p className="text-muted-foreground text-sm">
						Liczba publikacji w tygodniu w każdym kanale. Z LinkedIna liczą się
						tylko posty, które oznaczysz jako opublikowane.
					</p>
				</div>
				<div ref={scroller} className="relative overflow-x-auto">
					<table className="border-separate border-spacing-0.5 text-xs">
						<thead>
							<tr>
								<th className="sticky left-0 bg-card">
									<span className="sr-only">Kanał</span>
								</th>
								{data.weeks.map((week, index) => (
									<th
										key={week.start}
										scope="col"
										className="max-w-7 whitespace-nowrap text-left font-normal text-muted-foreground"
									>
										<span className="sr-only">
											tydzień od {shortDay(week.start)}
										</span>
										<span aria-hidden="true">
											{index === 0 ||
											data.weeks[index - 1]?.start.slice(0, 7) !==
												week.start.slice(0, 7)
												? monthName(week.start).slice(0, 3)
												: ""}
										</span>
									</th>
								))}
							</tr>
						</thead>
						<tbody>
							{CHANNELS.map((channel) => (
								<tr key={channel}>
									<th
										scope="row"
										className="sticky left-0 bg-card pr-3 text-left font-normal"
									>
										{CHANNEL_LABEL[channel]}
									</th>
									{data.weeks.map((week) => {
										const cell = week.cells.find(
											(entry) => entry.channel === channel,
										);
										return (
											<td key={week.start} className="p-0">
												<RhythmCell
													label={`${CHANNEL_LABEL[channel]}, tydzień od ${shortDay(week.start)}`}
													published={cell?.published ?? 0}
													planned={cell?.planned ?? 0}
												/>
											</td>
										);
									})}
								</tr>
							))}
						</tbody>
					</table>
				</div>
				<div className="flex flex-wrap gap-4 text-muted-foreground text-xs">
					{["brak", "1", "2", "3 i więcej"].map((label, level) => (
						<LegendKey key={label} label={label} className={LEVELS[level]} />
					))}
					<LegendKey label="w planie" className={PLANNED} />
				</div>
			</section>

			<section className="flex flex-col gap-1">
				<h2 className="font-medium text-base">
					{data.withoutPost.length
						? `Wpisy bez posta w social mediach: ${data.withoutPost.length}`
						: "Każdy wpis ma post albo szkic posta"}
				</h2>
				{data.withoutPost.map((entry) => (
					<div
						key={entry.topicId}
						className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b py-2 text-sm last:border-b-0"
					>
						<span className="min-w-0 flex-1 basis-64">{entry.title}</span>
						<span className="text-muted-foreground text-xs tabular-nums">
							{shortDay(entry.day)}.{entry.day.slice(0, 4)}
						</span>
						<Button
							variant="outline"
							size="sm"
							disabled={actions.addChannels.isPending}
							onClick={() =>
								actions.addChannels.mutate(
									{
										topicId: entry.topicId,
										channels: ["FACEBOOK", "INSTAGRAM"],
									},
									{ onSuccess: () => onOpen(entry.topicId, "FACEBOOK") },
								)
							}
						>
							Dodaj szkic posta
						</Button>
					</div>
				))}
			</section>
		</div>
	);
}

function RhythmCell({
	label,
	published,
	planned,
}: {
	label: string;
	published: number;
	planned: number;
}) {
	const parts = [
		...(published ? [`opublikowane ${published}`] : []),
		...(planned ? [`w planie ${planned}`] : []),
	];
	const text = `${label}: ${parts.join(", ") || "brak publikacji"}`;

	return (
		<Tooltip>
			<TooltipTrigger asChild>
				<span
					role="img"
					aria-label={text}
					className={cn(
						"flex size-7 items-center justify-center rounded-sm tabular-nums",
						published || !planned
							? LEVELS[Math.min(published, LEVELS.length - 1)]
							: PLANNED,
					)}
				>
					{published || planned || null}
				</span>
			</TooltipTrigger>
			<TooltipContent>{text}</TooltipContent>
		</Tooltip>
	);
}

function LegendKey({
	label,
	className,
}: {
	label: string;
	className?: string;
}) {
	return (
		<span className="flex items-center gap-1.5">
			<span className={cn("size-3.5 rounded-sm", className)} />
			{label}
		</span>
	);
}
