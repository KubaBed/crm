"use client";

import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "@crm/ui/components/collapsible";
import {
	ScheduleItem,
	ScheduleTray,
} from "@crm/ui/components/schedule-calendar";
import {
	type Channel,
	groupCards,
	type Look,
	lookOf,
	type PublicationCard,
	whenLabel,
} from "@/lib/publications";
import { CardFace, toneOf } from "./publication-marks";

export const QUEUE_TARGET = "queue";

export const QUEUE_CARD = "queue:";

export function PublicationsQueue({
	items,
	filtered,
	droppable,
	selectedTopic,
	onOpen,
}: {
	items: PublicationCard[];
	filtered: boolean;
	droppable: boolean;
	selectedTopic: string | null;
	onOpen: (topicId: string, channel: Channel) => void;
}) {
	const groupsOf = (look: Look) =>
		groupCards(items.filter((item) => lookOf(item) === look));
	const shared = { droppable, selectedTopic, onOpen };
	const approved = groupsOf("APPROVED");
	const expired = groupsOf("EXPIRED");
	const failed = groupsOf("FAILED");

	return (
		<ScheduleTray id={QUEUE_TARGET} enabled={droppable}>
			<h2 className="border-b px-4 py-3 font-medium text-sm">Kolejka</h2>
			<div className="relative flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4">
				{failed.length ? (
					<QueueGroup title="Nie wyszło" groups={failed} {...shared} />
				) : null}
				<QueueGroup
					title="Czeka na Ciebie"
					groups={groupsOf("REVIEW")}
					empty={
						filtered ? "W tych kanałach nic nie czeka." : "Wszystko sprawdzone."
					}
					{...shared}
				/>
				{approved.length ? (
					<QueueGroup
						title="Zaakceptowane bez terminu"
						groups={approved}
						{...shared}
					/>
				) : null}
				<QueueGroup
					title="Szkice bez terminu"
					groups={groupsOf("DRAFT")}
					empty={
						droppable
							? "Przeciągnij tu kartę z kalendarza, żeby zdjąć termin."
							: "Nie ma szkiców bez terminu."
					}
					{...shared}
				/>
				<QueueGroup
					title="Pomysły"
					groups={groupsOf("IDEA")}
					empty="Nie ma pomysłów."
					{...shared}
				/>
				{expired.length ? (
					<Collapsible>
						<CollapsibleTrigger className="font-medium text-muted-foreground text-xs underline underline-offset-4">
							Przeterminowane, do decyzji ({expired.length})
						</CollapsibleTrigger>
						<CollapsibleContent className="flex flex-col gap-1.5 pt-2">
							<QueueCards groups={expired} {...shared} />
						</CollapsibleContent>
					</Collapsible>
				) : null}
			</div>
		</ScheduleTray>
	);
}

type CardsProps = {
	groups: PublicationCard[][];
	droppable: boolean;
	selectedTopic: string | null;
	onOpen: (topicId: string, channel: Channel) => void;
};

function QueueGroup({
	title,
	empty,
	...cards
}: CardsProps & { title: string; empty?: string }) {
	return (
		<section className="flex flex-col gap-1.5">
			<h3 className="flex gap-1.5 font-medium text-xs">
				{title}
				<span className="text-muted-foreground tabular-nums">
					{cards.groups.length || null}
				</span>
			</h3>
			{cards.groups.length ? (
				<QueueCards {...cards} />
			) : (
				<p className="text-muted-foreground text-xs">{empty}</p>
			)}
		</section>
	);
}

function QueueCards({ groups, droppable, selectedTopic, onOpen }: CardsProps) {
	return groups.map((group) => {
		const [first] = group;
		if (!first) return null;
		return (
			<ScheduleItem
				key={first.id}
				id={`${QUEUE_CARD}${first.id}`}
				tone={toneOf(first)}
				selected={first.topicId === selectedTopic}
				draggable={droppable && first.status !== "EXPIRED"}
				onSelect={() => onOpen(first.topicId, first.channel)}
			>
				<CardFace items={group} showTime={false} />
				{first.status === "REVIEW" || lookOf(first) === "FAILED" ? (
					<span className="text-muted-foreground">{whenLabel(first)}</span>
				) : null}
			</ScheduleItem>
		);
	});
}
