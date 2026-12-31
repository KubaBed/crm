"use client";

import Add from "@carbon/icons-react/es/Add";
import ChevronLeft from "@carbon/icons-react/es/ChevronLeft";
import ChevronRight from "@carbon/icons-react/es/ChevronRight";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@crm/ui/components/alert-dialog";
import { Badge } from "@crm/ui/components/badge";
import { Button } from "@crm/ui/components/button";
import { Icon } from "@crm/ui/components/icon";
import {
	ScheduleItemPreview,
	ScheduleProvider,
} from "@crm/ui/components/schedule-calendar";
import { Spinner } from "@crm/ui/components/spinner";
import { ToggleGroup, ToggleGroupItem } from "@crm/ui/components/toggle-group";
import { useMediaQuery } from "@crm/ui/hooks/use-media-query";
import { formatDay, zonedDay } from "@crm/ui/lib/format";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useQueryStates } from "nuqs";
import { useState } from "react";
import { DetailSheet } from "@/components/detail-sheet";
import {
	PageShellActions,
	PageShellContent,
	PageShellHeader,
	PageShellHeading,
	PageShellTitle,
} from "@/components/page-shell";
import { SheetTitle } from "@/components/responsive-sheet";
import {
	addDays,
	CHANNEL_LABEL,
	CHANNELS,
	type Channel,
	channelNames,
	DEFAULT_TIME,
	daysBetween,
	groupCards,
	isLocked,
	lookOf,
	monthName,
	moveResult,
	type Publication,
	type PublicationCard,
	whenLabel,
} from "@/lib/publications";
import { useTRPC } from "@/lib/trpc/client";
import { NewDraftForm } from "./new-draft-form";
import { CardFace, CHANNEL_ICON, toneOf } from "./publication-marks";
import { PublicationPanel } from "./publication-panel";
import { PublicationsCalendar } from "./publications-calendar";
import { PublicationsList } from "./publications-list";
import {
	boardRange,
	CALENDAR,
	type Layout,
	publicationParsers,
} from "./publications-params";
import {
	PublicationsQueue,
	QUEUE_CARD,
	QUEUE_TARGET,
} from "./publications-queue";
import { PublicationsRhythm } from "./publications-rhythm";
import { type Move, usePublicationActions } from "./use-publication-actions";

const LAYOUT_LABEL = {
	calendar: "Kalendarz",
	list: "Lista",
	queue: "Kolejka",
	rhythm: "Rytm",
} satisfies Record<Layout, string>;

type Draft = { day: string | null };

export function PublicationsView() {
	const trpc = useTRPC();
	const desktop = useMediaQuery("(min-width: 1024px)", true);
	const [params, setParams] = useQueryStates(publicationParsers);
	const [hidden, setHidden] = useState<Channel[]>([]);
	const [draft, setDraft] = useState<Draft | null>(null);
	const [confirming, setConfirming] = useState<Move[] | null>(null);
	const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
	const actions = usePublicationActions();

	const layouts: Layout[] = desktop
		? ["calendar", "list", "rhythm"]
		: ["list", "queue", "rhythm"];
	const layout =
		params.layout && layouts.includes(params.layout)
			? params.layout
			: (layouts[0] ?? "list");

	const now = zonedDay(new Date());
	const range = boardRange(layout, params.from, now);
	const start = range.from;

	const board = useQuery(
		trpc.publications.board.queryOptions(range, {
			placeholderData: keepPreviousData,
			refetchOnWindowFocus: true,
		}),
	);

	if (board.isError) {
		return (
			<div className="flex flex-col items-start gap-3 py-12">
				<p className="text-sm">Nie udało się wczytać publikacji.</p>
				<Button variant="outline" onClick={() => void board.refetch()}>
					Spróbuj ponownie
				</Button>
			</div>
		);
	}

	if (!board.data) {
		return (
			<div className="flex flex-1 justify-center py-12">
				<Spinner />
			</div>
		);
	}

	const { today, syncedAt, publishes } = board.data;
	const place = (item: PublicationCard) => {
		const spot = actions.moved[item.id];
		return spot ? { ...item, ...spot } : item;
	};
	const visible = (item: PublicationCard) => !hidden.includes(item.channel);
	const known = new Map(
		[...board.data.planned, ...board.data.queue].map((item) => [item.id, item]),
	);
	const all = [...known.values()].map(place);
	const planned = all.filter(
		(item) => item.day && item.status !== "EXPIRED" && visible(item),
	);
	const queue = all.filter(
		(item) =>
			visible(item) &&
			(["REVIEW", "EXPIRED", "FAILED"].includes(lookOf(item)) || !item.day),
	);
	const failed = all.filter((item) => lookOf(item) === "FAILED");
	const waiting = groupCards(all.filter((item) => item.status === "REVIEW"));

	const open = (topicId: string, channel: Channel) => {
		setDraft(null);
		void setParams({ topic: topicId, channel });
	};
	const close = () => {
		setDraft(null);
		void setParams({ topic: null, channel: null });
	};
	const startDraft = (day: string | null) => {
		void setParams({ topic: null, channel: null });
		setDraft({ day });
	};
	const look = (item: Publication) => {
		const key = `${item.id}:${item.revision}`;
		if (!seen.has(key)) setSeen(new Set([...seen, key]));
	};

	const run = (moves: Move[]) => {
		const [first] = moves;
		if (!first) return;
		const from = first.item.day;
		const moving = new Set(moves.map((move) => move.item.id));
		const shift = from && first.day ? daysBetween(from, first.day) : 0;
		const rest = [...known.values()].filter(
			(item) =>
				item.topicId === first.item.topicId &&
				!moving.has(item.id) &&
				item.day !== null &&
				!isLocked(item) &&
				item.status !== "APPROVED" &&
				item.status !== "EXPIRED",
		);
		const followed = rest.flatMap((item) =>
			item.day
				? [{ item, day: addDays(item.day, shift), time: item.time }]
				: [],
		);
		const possible =
			shift !== 0 &&
			followed.length > 0 &&
			followed.every((move) => move.day > today);

		actions.move(
			moves,
			possible
				? {
						label: channelNames(rest).replace("Blog", "blog"),
						moves: followed,
					}
				: undefined,
		);
	};

	const requestMove = (
		items: PublicationCard[],
		day: string | null,
		time?: string,
	) => {
		const moves = items
			.map((item) => ({
				item: known.get(item.id) ?? item,
				day,
				time:
					day && item.channel !== "BLOG"
						? (time ?? item.time ?? DEFAULT_TIME)
						: null,
			}))
			.filter(
				({ item, ...to }) => item.day !== to.day || item.time !== to.time,
			);
		if (!moves.length) return;
		if (moves.some(({ item }) => item.status === "APPROVED")) {
			setConfirming(moves);
			return;
		}
		run(moves);
	};

	const groupOf = (cardId: string) => {
		const id = cardId.replace(QUEUE_CARD, "");
		return groupCards(all).find((group) =>
			group.some((item) => item.id === id),
		);
	};

	const panel = draft ? (
		<NewDraftForm
			key={draft.day ?? "none"}
			day={draft.day}
			today={today}
			actions={actions}
			onClose={close}
			onCreated={open}
		/>
	) : params.topic ? (
		<PublicationPanel
			key={params.topic}
			topicId={params.topic}
			channel={params.channel}
			actions={actions}
			seen={seen}
			onSee={look}
			onOpen={open}
			onMove={requestMove}
			onClose={close}
		/>
	) : null;

	const queuePanel = (
		<PublicationsQueue
			items={queue}
			filtered={hidden.length > 0}
			droppable={desktop}
			selectedTopic={params.topic}
			onOpen={open}
		/>
	);

	const layoutToggle = (
		<ToggleGroup
			type="single"
			variant="outline"
			size="sm"
			spacing={0}
			value={layout}
			onValueChange={(value) => {
				const next = layouts.find((entry) => entry === value);
				if (next) void setParams({ layout: next });
			}}
			aria-label="Widok"
		>
			{layouts.map((value) => (
				<ToggleGroupItem key={value} value={value}>
					{LAYOUT_LABEL[value]}
				</ToggleGroupItem>
			))}
		</ToggleGroup>
	);

	return (
		<>
			<PageShellHeader>
				<PageShellHeading>
					<div className="col-start-1 flex flex-wrap items-center gap-3">
						<PageShellTitle>Publikacje</PageShellTitle>
						<Badge variant={waiting.length ? "default" : "outline"}>
							{waiting.length
								? `Czeka na Ciebie: ${waiting.length}`
								: "Nic nie czeka"}
						</Badge>
						{failed.length ? (
							<Badge variant="alert">Nie wyszło: {failed.length}</Badge>
						) : null}
					</div>
				</PageShellHeading>
				<PageShellActions>
					{desktop ? layoutToggle : null}
					<Button onClick={() => startDraft(null)}>
						<Icon icon={Add} data-icon="inline-start" />
						Nowy szkic
					</Button>
				</PageShellActions>
			</PageShellHeader>

			{desktop ? null : layoutToggle}

			{layout === "rhythm" ? null : (
				<div className="flex flex-wrap items-center gap-2">
					{layout === "calendar" ? (
						<>
							<Button
								variant="outline"
								size="icon"
								aria-label="Wcześniejsze tygodnie"
								onClick={() =>
									void setParams({ from: addDays(start, -CALENDAR.stepDays) })
								}
							>
								<Icon icon={ChevronLeft} />
							</Button>
							<Button
								variant="outline"
								onClick={() => void setParams({ from: null })}
							>
								Dziś
							</Button>
							<Button
								variant="outline"
								size="icon"
								aria-label="Późniejsze tygodnie"
								onClick={() =>
									void setParams({ from: addDays(start, CALENDAR.stepDays) })
								}
							>
								<Icon icon={ChevronRight} />
							</Button>
							<h2 className="font-medium text-sm">
								{rangeLabel(range.from, range.to)}
							</h2>
						</>
					) : null}
					<ToggleGroup
						type="multiple"
						variant="outline"
						size="sm"
						spacing={1}
						className="lg:ml-auto"
						value={CHANNELS.filter((channel) => !hidden.includes(channel))}
						onValueChange={(value) =>
							setHidden(CHANNELS.filter((channel) => !value.includes(channel)))
						}
						aria-label="Pokaż kanały"
					>
						{CHANNELS.map((channel) => (
							<ToggleGroupItem
								key={channel}
								value={channel}
								aria-label={CHANNEL_LABEL[channel]}
							>
								<Icon icon={CHANNEL_ICON[channel]} />
								<span className="hidden xl:inline">
									{CHANNEL_LABEL[channel]}
								</span>
							</ToggleGroupItem>
						))}
					</ToggleGroup>
				</div>
			)}

			<PageShellContent className="min-h-0">
				<ScheduleProvider
					onDrop={(id, target) => {
						const group = groupOf(id);
						if (group)
							requestMove(group, target === QUEUE_TARGET ? null : target);
					}}
					renderOverlay={(id) => {
						const group = groupOf(id);
						return group?.[0] ? (
							<ScheduleItemPreview tone={toneOf(group[0])}>
								<CardFace items={group} />
							</ScheduleItemPreview>
						) : null;
					}}
				>
					<div className="flex min-h-0 flex-1 gap-4">
						<div className="flex min-h-0 min-w-0 flex-1 flex-col">
							{layout === "calendar" ? (
								<PublicationsCalendar
									start={start}
									days={CALENDAR.days}
									today={today}
									items={planned}
									suggest={hidden.length === 0}
									selectedTopic={params.topic}
									onOpen={open}
									onAdd={startDraft}
								/>
							) : null}
							{layout === "list" ? (
								<PublicationsList
									today={today}
									items={planned.filter(
										(item) => item.day !== null && item.day >= today,
									)}
									onOpen={open}
								/>
							) : null}
							{layout === "queue" ? queuePanel : null}
							{layout === "rhythm" ? (
								<PublicationsRhythm actions={actions} onOpen={open} />
							) : null}
						</div>
						{desktop && layout !== "rhythm" ? (
							<aside
								className="flex min-h-0 w-88 shrink-0 flex-col xl:w-110"
								aria-label={panel ? "Szczegóły" : "Kolejka"}
							>
								{panel ? (
									<div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card">
										{panel}
									</div>
								) : (
									queuePanel
								)}
							</aside>
						) : null}
					</div>
				</ScheduleProvider>
			</PageShellContent>

			<p className="text-muted-foreground text-xs">
				{publishes
					? "Zaakceptowane posty na Facebooku, Instagramie i w Story publikują się same w ustawionym terminie."
					: "Planner nie publikuje postów."}{" "}
				{syncedAt
					? `Ostatnia synchronizacja: ${formatDay(zonedDay(new Date(syncedAt)))}.`
					: "Nie było jeszcze synchronizacji."}
			</p>

			{desktop && layout !== "rhythm" ? null : (
				<DetailSheet
					open={panel !== null}
					onOpenChange={(next) => {
						if (!next) close();
					}}
					size="lg"
				>
					<SheetTitle className="sr-only">Szczegóły publikacji</SheetTitle>
					{panel}
				</DetailSheet>
			)}

			<ConfirmMove
				moves={confirming}
				publishes={publishes}
				onCancel={() => setConfirming(null)}
				onConfirm={(moves) => {
					setConfirming(null);
					run(moves);
				}}
			/>
		</>
	);
}

function confirmText(first: Move, moves: Move[], publishes: boolean) {
	const names = channelNames(moves.map((move) => move.item));
	const result = moveResult(
		moves.map((move) => move.item),
		publishes,
	);
	if (!first.day) {
		return {
			title: "Zdjąć zaakceptowany termin?",
			description: `${names}: teraz ${whenLabel(first.item)}. Karta wróci do kolejki, a akceptacja zostanie.`,
			confirm: "Zdejmij termin",
		};
	}
	if (!first.item.day) {
		return {
			title: "Ustawić termin publikacji?",
			description: `${names}: ${whenLabel(first)}. ${result}`,
			confirm: "Ustaw termin",
		};
	}
	return {
		title: "Zmienić zaakceptowany termin?",
		description: `${names}: ${whenLabel(first.item)} → ${whenLabel(first)}. ${result}`,
		confirm: "Zmień termin",
	};
}

function ConfirmMove({
	moves,
	publishes,
	onCancel,
	onConfirm,
}: {
	moves: Move[] | null;
	publishes: boolean;
	onCancel: () => void;
	onConfirm: (moves: Move[]) => void;
}) {
	const first = moves?.[0];
	const text = first && moves ? confirmText(first, moves, publishes) : null;

	return (
		<AlertDialog
			open={first !== undefined}
			onOpenChange={(open) => {
				if (!open) onCancel();
			}}
		>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>{text?.title}</AlertDialogTitle>
					<AlertDialogDescription>{text?.description}</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>Zostaw</AlertDialogCancel>
					<AlertDialogAction onClick={() => moves && onConfirm(moves)}>
						{text?.confirm}
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}

function rangeLabel(from: string, to: string): string {
	return `${Number(from.slice(8))} ${monthName(from)} - ${Number(to.slice(8))} ${monthName(to)} ${to.slice(0, 4)}`;
}
