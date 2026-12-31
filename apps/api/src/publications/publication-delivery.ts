import { randomBytes } from "node:crypto";
import type {
	Prisma,
	PublicationChannel,
	PublicationDeliveryState,
} from "@crm/db";
import { DELIVERY } from "./publication-delivery-config";

export const DELIVERED_CHANNELS: readonly PublicationChannel[] = [
	"FACEBOOK",
	"INSTAGRAM",
	"STORY",
];

export const BUSY_STATES: readonly PublicationDeliveryState[] = [
	"SENDING",
	"CONFIRMING",
];

export const ACTIVE_STATES: readonly PublicationDeliveryState[] = [
	"WAITING",
	"PREPARING",
	"READY",
	...BUSY_STATES,
];

export const LATE_MESSAGE =
	"Minęły ponad 2 godziny od terminu, a post nie wyszedł.";

export function isDelivered(channel: PublicationChannel): boolean {
	return DELIVERED_CHANNELS.includes(channel);
}

export const UNCERTAIN_MESSAGE =
	"Nie wiadomo, czy post wyszedł. Sprawdź profil, zanim spróbujesz ponownie.";

export function freshDelivery(revision: number) {
	return {
		revision,
		state: "WAITING",
		attempts: 0,
		nextAttemptAt: null,
		leaseUntil: null,
		containerId: null,
		postId: null,
		permalink: null,
		error: null,
		note: null,
		fileToken: randomBytes(24).toString("base64url"),
		startedAt: null,
		sentAt: null,
	} satisfies Omit<
		Prisma.PublicationDeliveryUncheckedCreateInput,
		"publicationId"
	>;
}

export function heldDelivery(revision: number) {
	return {
		...freshDelivery(revision),
		state: "FAILED",
		error: UNCERTAIN_MESSAGE,
	} satisfies Prisma.PublicationDeliveryUncheckedUpdateInput;
}

export function lateBefore(now = Date.now()): Date {
	return new Date(now - DELIVERY.window.giveUpAfterMs);
}

export function linkLine(
	channel: PublicationChannel,
	link: string | null,
	text: string,
): string | null {
	if (!link || !isDelivered(channel) || channel === "STORY") return null;
	if (text.includes(link)) return null;
	const blog = /^https?:\/\/(www\.)?[^/]+\/blog\//.test(link);
	return `${blog ? "Cały wpis" : "Link"} 👉 ${link}`;
}

export function facebookText(text: string, link: string | null): string {
	return [text.trim(), linkLine("FACEBOOK", link, text)]
		.filter(Boolean)
		.join("\n\n");
}
