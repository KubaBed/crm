export const PUBLICATION_TIME_ZONE = "Europe/Warsaw";

const zonedFormat = new Intl.DateTimeFormat("en-CA", {
	timeZone: PUBLICATION_TIME_ZONE,
	year: "numeric",
	month: "2-digit",
	day: "2-digit",
	hour: "2-digit",
	minute: "2-digit",
	hourCycle: "h23",
});

export type ZonedMoment = { day: string; time: string };

export function toZoned(date: Date): ZonedMoment {
	const parts = Object.fromEntries(
		zonedFormat.formatToParts(date).map((part) => [part.type, part.value]),
	);

	return {
		day: `${parts.year}-${parts.month}-${parts.day}`,
		time: `${parts.hour}:${parts.minute}`,
	};
}

export function fromZoned(day: string, time: string): Date {
	const wanted = Date.parse(`${day}T${time}:00Z`);
	let guess = wanted;

	for (let pass = 0; pass < 2; pass += 1) {
		const shown = toZoned(new Date(guess));
		guess += wanted - Date.parse(`${shown.day}T${shown.time}:00Z`);
	}

	return new Date(guess);
}

export function addDays(day: string, days: number): string {
	const date = new Date(`${day}T00:00:00Z`);
	date.setUTCDate(date.getUTCDate() + days);
	return date.toISOString().slice(0, 10);
}

export function mondayOf(day: string): string {
	const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
	return addDays(day, -((weekday + 6) % 7));
}
