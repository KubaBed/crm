"use client";

import { Button } from "@crm/ui/components/button";
import {
	type Channel,
	groupCards,
	longDay,
	type PublicationCard,
} from "@/lib/publications";
import { ChannelIcons, OpenComments, StatusBadge } from "./publication-marks";

export function PublicationsList({
	today,
	items,
	onOpen,
}: {
	today: string;
	items: PublicationCard[];
	onOpen: (topicId: string, channel: Channel) => void;
}) {
	const sorted = [...items].sort((a, b) =>
		`${a.day}${a.time ?? ""}`.localeCompare(`${b.day}${b.time ?? ""}`),
	);
	const days = [...new Set(sorted.flatMap((item) => item.day ?? []))];

	if (!days.length) {
		return (
			<p className="rounded-lg border bg-card p-4 text-muted-foreground text-sm">
				Nic nie ma terminu w tych kanałach. Wybierz szkic z kolejki i ustaw
				datę.
			</p>
		);
	}

	return (
		<div className="relative flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto rounded-lg border bg-card p-4">
			{days.map((day) => (
				<section key={day} className="flex flex-col gap-1">
					<h2 className="font-medium text-muted-foreground text-xs">
						{longDay(day)}
						{day === today ? ", dziś" : ""}
					</h2>
					{groupCards(sorted.filter((item) => item.day === day)).map(
						(group) => {
							const [first] = group;
							if (!first) return null;
							return (
								<Button
									key={first.id}
									variant="ghost"
									className="h-auto min-h-11 w-full flex-wrap justify-start gap-x-3 gap-y-1 whitespace-normal py-2 text-left"
									onClick={() => onOpen(first.topicId, first.channel)}
								>
									<span className="w-10 shrink-0 text-muted-foreground tabular-nums">
										{first.time ?? "wpis"}
									</span>
									<span className="min-w-0 flex-1 basis-48">{first.title}</span>
									<OpenComments items={group} />
									<StatusBadge status={first.status} />
									<ChannelIcons items={group} />
								</Button>
							);
						},
					)}
				</section>
			))}
		</div>
	);
}
