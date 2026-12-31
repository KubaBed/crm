"use client";

import Checkmark from "@carbon/icons-react/es/Checkmark";
import Close from "@carbon/icons-react/es/Close";
import Send from "@carbon/icons-react/es/Send";
import Warning from "@carbon/icons-react/es/Warning";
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
import { Button } from "@crm/ui/components/button";
import { Icon } from "@crm/ui/components/icon";
import { Input } from "@crm/ui/components/input";
import { Spinner } from "@crm/ui/components/spinner";
import { Tabs, TabsList, TabsTrigger } from "@crm/ui/components/tabs";
import { Textarea } from "@crm/ui/components/textarea";
import { LOCALE, TIME_ZONE } from "@crm/ui/lib/format";
import { cn } from "@crm/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
	addDays,
	approvalWarning,
	CHANNEL_LABEL,
	CHANNELS,
	type Channel,
	channelNames,
	DEFAULT_TIME,
	eventText,
	footerState,
	goesOutAlone,
	isLocked,
	matesOf,
	type Publication,
	type PublicationTopic,
	retryText,
	whenLabel,
} from "@/lib/publications";
import { useTRPC } from "@/lib/trpc/client";
import { CHANNEL_ICON, StatusBadge } from "./publication-marks";
import { PublicationPreview } from "./publication-preview";
import type { PublicationActions } from "./use-publication-actions";

const stampFormat = new Intl.DateTimeFormat(LOCALE, {
	timeZone: TIME_ZONE,
	day: "numeric",
	month: "2-digit",
	hour: "2-digit",
	minute: "2-digit",
});

const dayFormat = new Intl.DateTimeFormat(LOCALE, {
	timeZone: TIME_ZONE,
	day: "numeric",
	month: "2-digit",
});

const stamp = (iso: string) => stampFormat.format(new Date(iso));
const dayStamp = (iso: string) => dayFormat.format(new Date(iso));

const SENDING_REFRESH_MS = 15_000;

type PanelProps = {
	topicId: string;
	channel: Channel | null;
	actions: PublicationActions;
	seen: ReadonlySet<string>;
	onSee: (item: Publication) => void;
	onOpen: (topicId: string, channel: Channel) => void;
	onMove: (items: Publication[], day: string | null, time?: string) => void;
	onClose: () => void;
};

export function PublicationPanel(props: PanelProps) {
	const trpc = useTRPC();
	const topic = useQuery(
		trpc.publications.topic.queryOptions(
			{ id: props.topicId },
			{
				retry: false,
				refetchOnWindowFocus: true,
				refetchInterval: ({ state }) =>
					state.data?.publications.some(
						({ delivery }) =>
							delivery?.state === "sending" ||
							(delivery?.state === "waiting" && delivery.due),
					)
						? SENDING_REFRESH_MS
						: false,
			},
		),
	);
	const item =
		topic.data?.publications.find((entry) => entry.channel === props.channel) ??
		topic.data?.publications[0];

	const { onSee } = props;
	useEffect(() => {
		if (item) onSee(item);
	}, [item, onSee]);

	if (topic.data && item) {
		return <PanelBody {...props} topic={topic.data} item={item} />;
	}

	return (
		<div className="flex flex-col items-center gap-3 p-6 text-sm">
			{topic.isPending ? (
				<Spinner />
			) : (
				<>
					<p>
						Nie udało się otworzyć tej publikacji. Mogła zostać usunięta z
						listy.
					</p>
					<Button variant="outline" onClick={props.onClose}>
						Zamknij
					</Button>
				</>
			)}
		</div>
	);
}

function PanelBody({
	topic,
	item,
	actions,
	seen,
	onOpen,
	onMove,
	onClose,
}: PanelProps & { topic: PublicationTopic; item: Publication }) {
	const [alone, setAlone] = useState(false);
	const [quote, setQuote] = useState<{ id: string; text: string } | null>(null);
	const composer = useRef<HTMLTextAreaElement>(null);

	const mates = matesOf(item, topic.publications);
	const moving = alone ? [item] : mates;
	const locked = isLocked(item);
	const notes = locked
		? []
		: item.comments.filter(
				(comment) => comment.actor === "ASSISTANT" && !comment.resolved,
			);
	const missing = CHANNELS.filter(
		(channel) => !topic.publications.some((entry) => entry.channel === channel),
	);

	const setDate = (day: string | null, time?: string) => {
		if (day && day <= topic.today) {
			toast("Najwcześniejszy termin to jutro.");
			return;
		}
		onMove(moving, day, time);
	};

	return (
		<>
			<div className="flex flex-col gap-2 border-b px-4 pt-3">
				<div className="flex items-start justify-between gap-3">
					<h2 className="min-w-0 pt-1 font-medium text-base/6 wrap-anywhere">
						{topic.title}
					</h2>
					<Button
						variant="ghost"
						size="icon"
						aria-label="Zamknij szczegóły"
						onClick={onClose}
					>
						<Icon icon={Close} />
					</Button>
				</div>
				<Tabs
					value={item.channel}
					onValueChange={(value) => {
						const next = CHANNELS.find((channel) => channel === value);
						if (next) onOpen(topic.id, next);
					}}
					className="overflow-x-auto"
				>
					<TabsList variant="line" aria-label="Kanały">
						{topic.publications.map((entry) => (
							<TabsTrigger key={entry.id} value={entry.channel}>
								<Icon icon={CHANNEL_ICON[entry.channel]} />
								{CHANNEL_LABEL[entry.channel]}
							</TabsTrigger>
						))}
					</TabsList>
				</Tabs>
			</div>

			<div className="relative flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 *:shrink-0">
				<div className="flex flex-col items-start gap-2">
					<div className="flex flex-wrap items-center gap-2">
						<StatusBadge item={item} />
						{item.delivery?.permalink ? (
							<Button variant="ghost" size="xs" asChild>
								<a
									href={item.delivery.permalink}
									target="_blank"
									rel="noopener noreferrer"
								>
									Otwórz post
								</a>
							</Button>
						) : null}
					</div>
					{item.delivery?.note ? (
						<p className="flex items-start gap-1.5 text-xs">
							<Icon icon={Warning} className="mt-0.5 size-3.5 shrink-0" />
							{item.delivery.note}
						</p>
					) : null}
					<div className="flex flex-wrap items-center gap-2">
						{locked || item.status === "EXPIRED" ? (
							<span className="text-muted-foreground text-sm">
								{whenLabel(item)}
							</span>
						) : (
							<PlanFields
								key={`${item.id}:${item.day}:${item.time}`}
								item={item}
								min={addDays(topic.today, 1)}
								onChange={setDate}
							/>
						)}
					</div>
					{!locked && mates.length > 1 ? (
						<p className="text-muted-foreground text-xs">
							{alone
								? `Zmieniasz termin tylko dla: ${CHANNEL_LABEL[item.channel]}.`
								: `Termin dotyczy: ${channelNames(mates)}.`}{" "}
							<button
								type="button"
								className="underline underline-offset-2"
								onClick={() => setAlone(!alone)}
							>
								{alone
									? `Zmień dla: ${channelNames(mates)}`
									: `Zmień tylko ${CHANNEL_LABEL[item.channel]}`}
							</button>
						</p>
					) : null}
					<BlogDependency item={item} topic={topic} />
				</div>

				{notes.length ? (
					<section className="flex flex-col gap-2 rounded-lg border bg-muted p-3">
						<h3 className="font-medium text-xs">
							{notes.length > 1 ? "Uwagi od Claude" : "Uwaga od Claude"}
						</h3>
						{notes.map((note) => (
							<div key={note.id} className="flex items-start gap-3 text-sm">
								<p className="min-w-0 flex-1 whitespace-pre-wrap wrap-anywhere">
									{note.body}
								</p>
								<Button
									variant="outline"
									size="xs"
									onClick={() =>
										actions.resolve.mutate({ id: note.id, resolved: true })
									}
								>
									Załatwione
								</Button>
							</div>
						))}
					</section>
				) : null}

				<PublicationPreview
					key={item.id}
					item={item}
					title={topic.title}
					actions={actions}
					onQuote={(text) => setQuote({ id: item.id, text })}
				/>

				{missing.length ? (
					<div className="flex flex-wrap items-center gap-2 text-xs">
						<span className="text-muted-foreground">Dodaj kanał:</span>
						{missing.map((channel) => (
							<Button
								key={channel}
								variant="outline"
								size="xs"
								disabled={actions.addChannels.isPending}
								onClick={() =>
									actions.addChannels.mutate(
										{ topicId: topic.id, channels: [channel] },
										{ onSuccess: () => onOpen(topic.id, channel) },
									)
								}
							>
								{CHANNEL_LABEL[channel]}
							</Button>
						))}
					</div>
				) : null}

				<History
					item={item}
					skip={notes.map((note) => note.id)}
					actions={actions}
				/>

				<Composer
					key={`composer-${item.id}`}
					item={item}
					inputRef={composer}
					quote={quote?.id === item.id ? quote.text : null}
					onClearQuote={() => setQuote(null)}
					actions={actions}
				/>
			</div>

			<PanelFooter
				item={item}
				mates={mates}
				canApprove={topic.canApprove}
				publishes={topic.publishes}
				seen={seen}
				actions={actions}
				onOpen={(channel) => onOpen(topic.id, channel)}
				onFix={() => {
					composer.current?.scrollIntoView({ block: "center" });
					composer.current?.focus();
				}}
				onClose={onClose}
			/>
		</>
	);
}

function PlanFields({
	item,
	min,
	onChange,
}: {
	item: Publication;
	min: string;
	onChange: (day: string | null, time?: string) => void;
}) {
	const [day, setDay] = useState(item.day ?? "");
	const [time, setTime] = useState(item.time ?? DEFAULT_TIME);
	const timed = item.channel !== "BLOG";
	const changed =
		day !== "" &&
		(day !== item.day || (timed && time !== "" && time !== item.time));

	return (
		<>
			<Input
				type="date"
				aria-label="Data"
				className="w-36"
				min={min}
				value={day}
				onChange={(event) => setDay(event.target.value)}
			/>
			{timed ? (
				<Input
					type="time"
					aria-label="Godzina"
					className="w-24"
					value={time}
					onChange={(event) => setTime(event.target.value)}
				/>
			) : null}
			{changed ? (
				<Button
					variant="contrast"
					onClick={() => onChange(day, timed ? time : undefined)}
				>
					{item.day ? "Zmień termin" : "Ustaw termin"}
				</Button>
			) : item.day ? (
				<Button variant="ghost" onClick={() => onChange(null)}>
					Zdejmij termin
				</Button>
			) : null}
		</>
	);
}

function BlogDependency({
	item,
	topic,
}: {
	item: Publication;
	topic: PublicationTopic;
}) {
	const blog = topic.publications.find((entry) => entry.channel === "BLOG");
	if (
		!blog ||
		item.channel === "BLOG" ||
		item.status === "PUBLISHED" ||
		blog.status === "PUBLISHED"
	) {
		return null;
	}
	const blogDate = blog.day
		? `Termin wpisu: ${whenLabel(blog)}.`
		: "Wpis nie ma jeszcze terminu.";
	const early = item.day !== null && (blog.day === null || blog.day > item.day);

	return (
		<p
			className={cn(
				"flex items-start gap-1.5 text-xs",
				early ? "text-destructive" : "text-muted-foreground",
			)}
		>
			<Icon icon={Warning} className="mt-0.5 size-3.5 shrink-0" />
			{early
				? `Post ma termin przed wpisem, do którego odsyła. ${blogDate}`
				: `Post odsyła do wpisu, którego nie ma jeszcze na stronie. ${blogDate}`}
		</p>
	);
}

function History({
	item,
	skip,
	actions,
}: {
	item: Publication;
	skip: string[];
	actions: PublicationActions;
}) {
	const entries = [
		...item.comments
			.filter((comment) => !skip.includes(comment.id))
			.map((comment) => ({ at: comment.createdAt, comment, event: null })),
		...item.events.map((event) => ({
			at: event.createdAt,
			comment: null,
			event,
		})),
	].sort((a, b) => a.at.localeCompare(b.at));
	const plannedStamp = item.channel === "BLOG" ? dayStamp : stamp;

	return (
		<section className="flex flex-col gap-3">
			<h3 className="font-medium text-sm">Komentarze i historia</h3>
			{entries.map(({ at, comment, event }) =>
				comment ? (
					<div
						key={comment.id}
						className={cn(
							"flex flex-col items-start gap-1 rounded-lg border p-3 text-sm",
							comment.resolved && "text-muted-foreground",
						)}
					>
						<p className="text-muted-foreground text-xs">
							<span className="font-medium text-foreground">
								{comment.authorName}
							</span>
							, {stamp(at)}
							{comment.resolved ? ", załatwione" : ""}
						</p>
						{comment.quote ? (
							<blockquote className="rounded-sm bg-muted px-2 py-1 text-muted-foreground text-xs">
								{comment.quote}
							</blockquote>
						) : null}
						<p className="whitespace-pre-wrap wrap-anywhere">{comment.body}</p>
						<Button
							variant="ghost"
							size="xs"
							onClick={() =>
								actions.resolve.mutate({
									id: comment.id,
									resolved: !comment.resolved,
								})
							}
						>
							{comment.resolved ? "Otwórz ponownie" : "Załatwione"}
						</Button>
					</div>
				) : event ? (
					<p key={event.id} className="text-muted-foreground text-xs">
						{eventText(event, plannedStamp)}. {event.authorName}, {stamp(at)}
					</p>
				) : null,
			)}
		</section>
	);
}

function Composer({
	item,
	inputRef,
	quote,
	onClearQuote,
	actions,
}: {
	item: Publication;
	inputRef: React.RefObject<HTMLTextAreaElement | null>;
	quote: string | null;
	onClearQuote: () => void;
	actions: PublicationActions;
}) {
	const [body, setBody] = useState("");

	const send = (sendBack: boolean) => {
		if (!body.trim()) {
			toast("Napisz, co poprawić.");
			inputRef.current?.focus();
			return;
		}
		actions.comment.mutate(
			{ id: item.id, body, quote, sendBack },
			{
				onSuccess: () => {
					setBody("");
					onClearQuote();
					toast(
						sendBack
							? `${CHANNEL_LABEL[item.channel]}: szkic wrócił do poprawki. Poproś Claude o poprawkę w sesji.`
							: "Komentarz dodany.",
					);
				},
			},
		);
	};

	return (
		<form
			className="flex flex-col gap-2"
			onSubmit={(event: FormEvent) => {
				event.preventDefault();
				send(false);
			}}
		>
			{quote ? (
				<div className="flex items-start gap-2 rounded-md bg-muted p-2 text-xs">
					<span className="min-w-0 flex-1 wrap-anywhere">{quote}</span>
					<Button
						type="button"
						variant="ghost"
						size="xs"
						onClick={onClearQuote}
					>
						Usuń
					</Button>
				</div>
			) : null}
			<Textarea
				ref={inputRef}
				aria-label="Komentarz"
				rows={3}
				maxLength={4000}
				value={body}
				onChange={(event) => setBody(event.target.value)}
				placeholder="Napisz, co poprawić. Zaznacz fragment wyżej, żeby się do niego odnieść."
			/>
			<div className="flex flex-wrap gap-2">
				<Button
					type="submit"
					variant="outline"
					disabled={actions.comment.isPending}
				>
					Dodaj komentarz
				</Button>
				{item.status === "REVIEW" ? (
					<Button
						type="button"
						variant="contrast"
						disabled={actions.comment.isPending}
						onClick={() => send(true)}
					>
						<Icon icon={Send} data-icon="inline-start" />
						Wyślij do poprawki
					</Button>
				) : null}
			</div>
		</form>
	);
}

function PanelFooter({
	item,
	mates,
	canApprove,
	publishes,
	seen,
	actions,
	onOpen,
	onFix,
	onClose,
}: {
	item: Publication;
	mates: Publication[];
	canApprove: boolean;
	publishes: boolean;
	seen: ReadonlySet<string>;
	actions: PublicationActions;
	onOpen: (channel: Channel) => void;
	onFix: () => void;
	onClose: () => void;
}) {
	const [asking, setAsking] = useState(false);
	const [retrying, setRetrying] = useState(false);
	const state = footerState(
		item,
		mates,
		(entry) => seen.has(`${entry.id}:${entry.revision}`),
		publishes,
	);
	const automatic = publishes && goesOutAlone(item.channel);
	const warning = approvalWarning(mates);
	const doubtful =
		item.delivery?.uncertain === true &&
		["blocked", "look", "approve", "approved"].includes(state.kind);
	const markButton = (
		<Button
			variant={item.channel === "LINKEDIN" ? "default" : "outline"}
			disabled={actions.markPublished.isPending}
			onClick={() => actions.markPublished.mutate({ id: item.id })}
		>
			Oznacz jako opublikowane
		</Button>
	);
	const ids = mates.map((mate) => mate.id);
	const names = channelNames(mates);
	const unresolved = mates.reduce(
		(total, mate) =>
			total +
			mate.comments.filter(
				(comment) => comment.actor === "PERSON" && !comment.resolved,
			).length,
		0,
	);

	const approve = () =>
		actions.approve.mutate(
			{ items: mates.map(({ id, revision }) => ({ id, revision })) },
			{
				onSuccess: () =>
					toast(`Zaakceptowane: ${names}.`, {
						action: {
							label: "Cofnij",
							onClick: () => actions.withdraw.mutate({ ids }),
						},
					}),
			},
		);

	const remove = () =>
		actions.archive.mutate(
			{ ids: [item.id] },
			{
				onSuccess: () => {
					onClose();
					toast("Usunięte z listy.", {
						action: {
							label: "Cofnij",
							onClick: () => actions.restore.mutate({ ids: [item.id] }),
						},
					});
				},
			},
		);

	const removeButton = (
		<Button
			variant="outline"
			disabled={actions.archive.isPending}
			onClick={remove}
		>
			Usuń z listy
		</Button>
	);
	const toDraftButton = (
		<Button
			disabled={actions.toDraft.isPending}
			onClick={() => actions.toDraft.mutate({ ids: [item.id] })}
		>
			Przenieś do szkiców
		</Button>
	);

	if (state.kind === "none") return null;

	return (
		<div className="flex shrink-0 flex-col gap-2 border-t p-4">
			{"message" in state ? <p className="text-sm">{state.message}</p> : null}
			{doubtful ? (
				<p className="text-sm">
					Nie wiadomo, czy ten post już wyszedł. Sprawdź profil.
				</p>
			) : null}
			<div className="flex flex-wrap gap-2">
				{state.kind === "expired" || state.kind === "idea" ? (
					<>
						{toDraftButton}
						{removeButton}
					</>
				) : null}
				{state.kind === "blocked" ? removeButton : null}
				{state.kind === "look" ? (
					<Button
						variant="contrast"
						className="flex-1"
						onClick={() => onOpen(state.next.channel)}
					>
						Dalej: {CHANNEL_LABEL[state.next.channel]}
					</Button>
				) : null}
				{state.kind === "approve" && canApprove ? (
					<Button
						variant={state.fixing ? "outline" : "default"}
						className="flex-1"
						disabled={actions.approve.isPending}
						onClick={() =>
							unresolved || automatic ? setAsking(true) : approve()
						}
					>
						<Icon icon={Checkmark} data-icon="inline-start" />
						{state.label}
					</Button>
				) : null}
				{item.status === "REVIEW" ? (
					<Button variant="outline" onClick={onFix}>
						Do poprawki
					</Button>
				) : null}
				{state.kind === "failed" && canApprove ? (
					<>
						<Button
							variant={state.uncertain ? "outline" : "default"}
							disabled={actions.retry.isPending}
							onClick={() => setRetrying(true)}
						>
							Spróbuj ponownie
						</Button>
						{markButton}
						<Button
							variant="outline"
							disabled={actions.withdraw.isPending}
							onClick={() => actions.withdraw.mutate({ ids: [item.id] })}
						>
							Cofnij akceptację
						</Button>
					</>
				) : null}
				{state.kind === "approved" && canApprove ? (
					<>
						{item.channel === "LINKEDIN" ? markButton : null}
						<Button
							variant="outline"
							disabled={actions.withdraw.isPending}
							onClick={() => actions.withdraw.mutate({ ids })}
						>
							Cofnij akceptację
						</Button>
					</>
				) : null}
				{doubtful && canApprove ? markButton : null}
			</div>

			<AlertDialog open={asking} onOpenChange={setAsking}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>
							{unresolved
								? "Zaakceptować mimo uwag?"
								: "Zaakceptować do publikacji?"}
						</AlertDialogTitle>
						<AlertDialogDescription>
							{automatic
								? item.day
									? `${names}: termin ${whenLabel(item)}. Publikacja ruszy sama, a do tego czasu możesz cofnąć akceptację.`
									: `${names}: publikacja ruszy sama w terminie, który ustawisz.`
								: null}{" "}
							{automatic ? warning : null}{" "}
							{unresolved
								? `Twoje niezałatwione uwagi: ${unresolved}. Po akceptacji zostaną w historii.`
								: null}
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>Wróć</AlertDialogCancel>
						<AlertDialogAction onClick={approve}>
							{unresolved ? "Akceptuję mimo to" : "Akceptuję"}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>

			<AlertDialog open={retrying} onOpenChange={setRetrying}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>Opublikować teraz?</AlertDialogTitle>
						<AlertDialogDescription>{retryText(item)}</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>Wróć</AlertDialogCancel>
						<AlertDialogAction
							onClick={() => actions.retry.mutate({ id: item.id })}
						>
							Opublikuj teraz
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</div>
	);
}
