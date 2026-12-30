import type { RouterOutputs } from "@/lib/trpc/types";

export type Board = RouterOutputs["publications"]["board"];
export type PublicationCard = Board["planned"][number];
export type PublicationTopic = RouterOutputs["publications"]["topic"];
export type Publication = PublicationTopic["publications"][number];
export type Channel = PublicationCard["channel"];
export type Status = PublicationCard["status"];

export const CHANNELS = [
	"BLOG",
	"FACEBOOK",
	"INSTAGRAM",
	"STORY",
	"LINKEDIN",
] as const satisfies readonly Channel[];

export const CHANNEL_LABEL = {
	BLOG: "Blog",
	FACEBOOK: "Facebook",
	INSTAGRAM: "Instagram",
	STORY: "Story",
	LINKEDIN: "LinkedIn",
} satisfies Record<Channel, string>;

const CHANNEL_SHORT = {
	...CHANNEL_LABEL,
	FACEBOOK: "FB",
	INSTAGRAM: "IG",
} satisfies Record<Channel, string>;

export const STATUS_LABEL = {
	IDEA: "Pomysł",
	DRAFT: "Szkic",
	REVIEW: "Czeka na Ciebie",
	APPROVED: "Zaakceptowane",
	SCHEDULED: "Zaplanowane",
	PUBLISHED: "Opublikowane",
	EXPIRED: "Przeterminowane",
} satisfies Record<Status, string>;

export const DEFAULT_TIME = "10:00";

export const WEEKDAYS = [
	"pon.",
	"wt.",
	"śr.",
	"czw.",
	"pt.",
	"sob.",
	"niedz.",
] as const;

const MONTHS = [
	"stycznia",
	"lutego",
	"marca",
	"kwietnia",
	"maja",
	"czerwca",
	"lipca",
	"sierpnia",
	"września",
	"października",
	"listopada",
	"grudnia",
] as const;

const SUGGESTED_WEEKDAYS = new Set([1, 3]);

export function addDays(day: string, days: number): string {
	const date = new Date(`${day}T00:00:00Z`);
	date.setUTCDate(date.getUTCDate() + days);
	return date.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
	return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}

export function weekdayOf(day: string): number {
	return (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
}

export function mondayOf(day: string): string {
	return addDays(day, -weekdayOf(day));
}

export function isSuggestedDay(day: string): boolean {
	return SUGGESTED_WEEKDAYS.has(weekdayOf(day));
}

export function monthName(day: string): string {
	return MONTHS[Number(day.slice(5, 7)) - 1] ?? "";
}

export function shortDay(day: string): string {
	return `${WEEKDAYS[weekdayOf(day)]} ${Number(day.slice(8))}.${day.slice(5, 7)}`;
}

export function longDay(day: string): string {
	return `${WEEKDAYS[weekdayOf(day)]} ${Number(day.slice(8))} ${monthName(day)}`;
}

type Moment = { day: string | null; time: string | null };

export function whenLabel({ day, time }: Moment): string {
	if (!day) return "bez terminu";
	return time ? `${shortDay(day)}, ${time}` : shortDay(day);
}

export function channelNames(
	items: readonly { channel: Channel }[],
	labels = CHANNEL_SHORT,
): string {
	const names = CHANNELS.filter((channel) =>
		items.some((item) => item.channel === channel),
	).map((channel) => labels[channel]);
	const last = names.pop();
	if (!last) return "";
	return names.length ? `${names.join(", ")} i ${last}` : last;
}

function groupKey(item: PublicationCard): string {
	const kind =
		item.channel === "BLOG" || item.channel === "LINKEDIN" ? item.channel : "";
	return [item.topicId, item.status, item.day, item.time, kind].join("|");
}

export function groupCards(
	items: readonly PublicationCard[],
): PublicationCard[][] {
	const groups = new Map<string, PublicationCard[]>();
	for (const item of items) {
		const key = groupKey(item);
		groups.set(key, [...(groups.get(key) ?? []), item]);
	}
	return [...groups.values()];
}

export function matesOf<TItem extends PublicationCard>(
	item: TItem,
	siblings: readonly TItem[],
): TItem[] {
	return siblings.filter((other) => groupKey(other) === groupKey(item));
}

export function isLocked(status: Status): boolean {
	return status === "PUBLISHED" || status === "SCHEDULED";
}

export function hasContent(item: Publication): boolean {
	return item.channel === "STORY"
		? item.imageId !== null
		: item.text.trim().length > 0;
}

export function imageUrl(id: string): string {
	return `/api/publications/images/${id}`;
}

export type DiffPart = { kind: "same" | "added" | "removed"; text: string };

export function diffWords(before: string, after: string): DiffPart[] {
	const a = before.split(/(\s+)/).filter(Boolean);
	const b = after.split(/(\s+)/).filter(Boolean);
	const width = b.length + 1;
	const table = new Uint16Array((a.length + 1) * width);

	for (let i = a.length - 1; i >= 0; i -= 1) {
		for (let j = b.length - 1; j >= 0; j -= 1) {
			table[i * width + j] =
				a[i] === b[j]
					? (table[(i + 1) * width + j + 1] ?? 0) + 1
					: Math.max(
							table[(i + 1) * width + j] ?? 0,
							table[i * width + j + 1] ?? 0,
						);
		}
	}

	const parts: DiffPart[] = [];
	const push = (kind: DiffPart["kind"], text: string) => {
		const last = parts.at(-1);
		if (last?.kind === kind) last.text += text;
		else parts.push({ kind, text });
	};

	let i = 0;
	let j = 0;
	while (i < a.length || j < b.length) {
		const left = a[i];
		const right = b[j];
		if (left !== undefined && left === right) {
			push("same", left);
			i += 1;
			j += 1;
		} else if (
			right === undefined ||
			(left !== undefined &&
				(table[(i + 1) * width + j] ?? 0) >= (table[i * width + j + 1] ?? 0))
		) {
			push("removed", left ?? "");
			i += 1;
		} else {
			push("added", right);
			j += 1;
		}
	}

	return parts;
}

export type FooterState =
	| { kind: "none" }
	| { kind: "blocked"; message: string }
	| { kind: "look"; message: string; next: Publication }
	| { kind: "approve"; message: string; label: string; fixing: boolean }
	| { kind: "approved"; message: string }
	| { kind: "scheduled"; message: string }
	| { kind: "idea" }
	| { kind: "expired" };

export function footerState(
	item: Publication,
	mates: readonly Publication[],
	isSeen: (item: Publication) => boolean,
): FooterState {
	const names = channelNames(mates);

	switch (item.status) {
		case "PUBLISHED":
			return { kind: "none" };
		case "EXPIRED":
			return { kind: "expired" };
		case "IDEA":
			return { kind: "idea" };
		case "SCHEDULED":
			return {
				kind: "scheduled",
				message: `${names}: termin ${whenLabel(item)}. Zaplanowano poza plannerem, więc tu nie zmienisz tekstu ani terminu.`,
			};
		case "APPROVED":
			return { kind: "approved", message: approvedMessage(item) };
		default:
	}

	const gaps = mates.filter((mate) => !hasContent(mate));
	if (gaps.length) {
		return {
			kind: "blocked",
			message: `Nie można jeszcze zaakceptować. Brakuje treści: ${channelNames(gaps)}.`,
		};
	}

	const unseen = mates.filter((mate) => !isSeen(mate));
	if (unseen[0]) {
		return {
			kind: "look",
			message: `Zanim zaakceptujesz, sprawdź też: ${channelNames(unseen)}.`,
			next: unseen[0],
		};
	}

	const fixing =
		item.status === "DRAFT" &&
		mates.some((mate) => mate.comments.some((comment) => !comment.resolved));

	return {
		kind: "approve",
		fixing,
		message: fixing
			? "Szkic jest w poprawkach i ma otwarte uwagi."
			: approveMessage(item),
		label: `Akceptuję ${approvalObject(item, mates)}`,
	};
}

function approvalObject(
	item: Publication,
	mates: readonly Publication[],
): string {
	if (mates.length > 1) return channelNames(mates);
	if (item.channel === "BLOG") return "treść wpisu";
	return item.channel === "STORY" ? "Story" : "post";
}

function approveMessage(item: Publication): string {
	if (item.channel === "BLOG") {
		return "Akceptujesz treść. Publikacja na stronie wymaga osobnej zgody.";
	}
	if (item.channel === "LINKEDIN") {
		return "Akceptujesz treść. Na LinkedInie publikujesz ręcznie.";
	}
	return item.day
		? "Akceptujesz treść i termin. Publikację uruchomimy osobno."
		: "Akceptujesz treść. Termin ustawisz później.";
}

function approvedMessage(item: Publication): string {
	if (item.channel === "BLOG") {
		return "Treść zaakceptowana. Wpis sam się nie opublikuje, potrzebna jest osobna zgoda.";
	}
	if (item.channel === "LINKEDIN") {
		return "Zaakceptowane. Skopiuj tekst i opublikuj go na LinkedInie.";
	}
	return item.day
		? `Zaakceptowane na ${whenLabel(item)}. Czeka na zaplanowanie.`
		: "Zaakceptowane. Ustaw termin publikacji.";
}

type Event = Publication["events"][number];

export function eventText(
	event: Event,
	format: (iso: string) => string,
): string {
	switch (event.kind) {
		case "CREATED":
			return "Dodane do plannera";
		case "TEXT_CHANGED":
			return "Zmiana tekstu";
		case "MEDIA_CHANGED":
			return "Zmiana grafiki albo linku";
		case "DATE_CHANGED":
			if (!event.toDate) return "Termin zdjęty";
			return event.fromDate
				? `Termin przesunięty z ${format(event.fromDate)} na ${format(event.toDate)}`
				: `Nowy termin: ${format(event.toDate)}`;
		case "SUBMITTED":
			return "Przekazane do akceptacji";
		case "SENT_BACK":
			return "Odesłane do poprawki";
		case "APPROVED":
			return "Zaakceptowane";
		case "APPROVAL_WITHDRAWN":
			return "Akceptacja cofnięta";
		case "MOVED_TO_DRAFT":
			return "Przeniesione do szkiców";
		case "SCHEDULED":
			return "Oznaczone jako zaplanowane poza plannerem";
		case "PUBLISHED":
			return "Oznaczone jako opublikowane";
		case "ARCHIVED":
			return "Usunięte z listy";
		case "RESTORED":
			return "Przywrócone na listę";
	}
}
