"use client";

import Add from "@carbon/icons-react/es/Add";
import { Button } from "@crm/ui/components/button";
import { Icon } from "@crm/ui/components/icon";
import {
	ScheduleDay,
	ScheduleGrid,
	ScheduleItem,
} from "@crm/ui/components/schedule-calendar";
import {
	addDays,
	type Channel,
	groupCards,
	isLocked,
	isSuggestedDay,
	monthName,
	type PublicationCard,
	shortDay,
	WEEKDAYS,
} from "@/lib/publications";
import { CardFace, STATUS_TONE } from "./publication-marks";

export function PublicationsCalendar({
	start,
	days,
	today,
	items,
	suggest,
	selectedTopic,
	onOpen,
	onAdd,
}: {
	start: string;
	days: number;
	today: string;
	items: PublicationCard[];
	suggest: boolean;
	selectedTopic: string | null;
	onOpen: (topicId: string, channel: Channel) => void;
	onAdd: (day: string) => void;
}) {
	return (
		<ScheduleGrid weekdays={WEEKDAYS}>
			{Array.from({ length: days }, (_, index) => {
				const day = addDays(start, index);
				const number = Number(day.slice(8));
				const inDay = items.filter((item) => item.day === day);
				const free =
					suggest &&
					day > today &&
					isSuggestedDay(day) &&
					inDay.every((item) => item.channel === "BLOG");

				return (
					<ScheduleDay
						key={day}
						id={day}
						state={day < today ? "past" : day === today ? "today" : "open"}
						label={
							index === 0 || number === 1
								? `${number} ${monthName(day)}`
								: String(number)
						}
					>
						{groupCards(inDay).map((group) => {
							const [first] = group;
							if (!first) return null;
							return (
								<ScheduleItem
									key={first.id}
									id={first.id}
									tone={STATUS_TONE[first.status]}
									selected={first.topicId === selectedTopic}
									draggable={!isLocked(first.status)}
									onSelect={() => onOpen(first.topicId, first.channel)}
								>
									<CardFace items={group} />
								</ScheduleItem>
							);
						})}
						{free ? (
							<Button
								variant="outline-ghost"
								size="xs"
								className="justify-between text-muted-foreground"
								aria-label={`Dodaj szkic na ${shortDay(day)}, 10:00`}
								onClick={() => onAdd(day)}
							>
								10:00
								<Icon icon={Add} />
							</Button>
						) : null}
					</ScheduleDay>
				);
			})}
		</ScheduleGrid>
	);
}
