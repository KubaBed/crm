import { parseAsString, parseAsStringLiteral } from "nuqs/server";
import { addDays, CHANNELS, mondayOf } from "@/lib/publications";
import { SEARCH_PARAM } from "@/lib/search-param-keys";

export const LAYOUTS = ["calendar", "list", "queue", "rhythm"] as const;

export type Layout = (typeof LAYOUTS)[number];

export const CALENDAR = { days: 35, stepDays: 28 } as const;

const LIST_DAYS = 180;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const publicationParsers = {
	[SEARCH_PARAM.publications.layout]: parseAsStringLiteral(LAYOUTS),
	[SEARCH_PARAM.publications.topic]: parseAsString,
	[SEARCH_PARAM.publications.channel]: parseAsStringLiteral(CHANNELS),
	[SEARCH_PARAM.publications.from]: parseAsString,
};

function validDay(value: string | null): string | null {
	return value && DAY.test(value) && !Number.isNaN(Date.parse(value))
		? value
		: null;
}

export function boardRange(layout: Layout, from: string | null, today: string) {
	if (layout !== "calendar") {
		return { from: today, to: addDays(today, LIST_DAYS) };
	}
	const start = mondayOf(validDay(from) ?? today);
	return { from: start, to: addDays(start, CALENDAR.days - 1) };
}
