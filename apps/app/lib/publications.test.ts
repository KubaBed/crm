import { describe, expect, it } from "bun:test";
import {
	approvalWarning,
	diffWords,
	footerState,
	groupCards,
	lookOf,
	matesOf,
	moveResult,
	type Publication,
	retryText,
	whenLabel,
} from "./publications";

function item(values: Partial<Publication>): Publication {
	return {
		id: values.channel ?? "FACEBOOK",
		topicId: "topic",
		title: "Temat",
		channel: "FACEBOOK",
		status: "REVIEW",
		day: "2027-01-14",
		time: "10:00",
		imageId: "image",
		openComments: 0,
		delivery: null,
		revision: 1,
		text: "Tekst",
		previousText: null,
		link: null,
		linkLine: null,
		video: false,
		videoId: null,
		imageType: "image/jpeg",
		gaps: [],
		comments: [],
		events: [],
		...values,
	};
}

const facebook = item({});
const instagram = item({ channel: "INSTAGRAM" });
const linkedin = item({ channel: "LINKEDIN" });

describe("groupCards", () => {
	it("keeps LinkedIn apart from the automated channels", () => {
		const groups = groupCards([facebook, instagram, linkedin]);
		expect(groups.map((group) => group.length)).toEqual([2, 1]);
		expect(matesOf(linkedin, [facebook, instagram, linkedin])).toEqual([
			linkedin,
		]);
	});
});

describe("footerState", () => {
	const both = [facebook, instagram];

	it("offers approval only after every channel was seen", () => {
		const state = footerState(facebook, both, (one) => one === facebook, false);
		expect(state).toMatchObject({ kind: "look", next: instagram });
		expect(footerState(facebook, both, () => true, false)).toMatchObject({
			kind: "approve",
			label: "Akceptuję FB i IG",
			fixing: false,
		});
	});

	it("blocks approval when a channel has no content", () => {
		const empty = item({ channel: "INSTAGRAM", text: "  " });
		expect(footerState(facebook, [facebook, empty], () => true, false)).toEqual(
			{
				kind: "blocked",
				message: "Nie można jeszcze zaakceptować. Brakuje treści: IG.",
			},
		);
	});

	it("says that a draft with open comments is being fixed", () => {
		const draft = item({
			status: "DRAFT",
			comments: [
				{
					id: "comment",
					actor: "PERSON",
					authorName: "Kuba",
					body: "Skróć",
					quote: null,
					resolved: false,
					createdAt: "2026-12-30T10:00:00.000Z",
				},
			],
		});
		expect(footerState(draft, [draft], () => true, false)).toMatchObject({
			fixing: true,
		});
	});

	it("does not promise publication while it is turned off", () => {
		const approved = item({ status: "APPROVED" });
		expect(footerState(approved, [approved], () => true, false)).toEqual({
			kind: "approved",
			message: "Zaakceptowane na czw. 14.01, 10:00. Czeka na zaplanowanie.",
		});
	});
});

describe("automatic publication", () => {
	const waiting = {
		state: "waiting",
		due: false,
		error: null,
		uncertain: false,
		note: null,
		permalink: null,
	} as const;
	const approved = item({ status: "APPROVED", delivery: waiting });
	const messageOf = (one: Publication) => {
		const state = footerState(one, [one], () => true, true);
		return "message" in state ? state.message : "";
	};

	it("promises it only for a post that has a delivery", () => {
		expect(lookOf(approved)).toBe("QUEUED");
		expect(messageOf(approved)).toContain("ruszy sama: czw. 14.01, 10:00");
		const early = item({ status: "APPROVED" });
		expect(lookOf(early)).toBe("APPROVED");
		expect(messageOf(early)).toContain("sam nie wyjdzie");
		const paused = item({
			status: "APPROVED",
			delivery: { ...waiting, state: "paused" },
		});
		expect(lookOf(paused)).toBe("APPROVED");
		expect(messageOf(paused)).toContain("wyłączone");
	});

	it("does not show a past hour once the post is due", () => {
		const due = { ...waiting, due: true };
		expect(messageOf(item({ status: "APPROVED", delivery: due }))).toBe(
			"Publikacja ruszy w ciągu kilku minut.",
		);
	});

	it("separates a channel that failed from the ones that wait", () => {
		const failed = item({
			channel: "INSTAGRAM",
			status: "APPROVED",
			delivery: { ...waiting, state: "failed", error: "Powód" },
		});
		expect(groupCards([approved, failed])).toHaveLength(2);
		expect(footerState(failed, [failed], () => true, true)).toEqual({
			kind: "failed",
			message: "Powód",
			uncertain: false,
		});
	});

	it("says a shared reason once and names only the channels it concerns", () => {
		const reason = "Termin już minął, ustaw nowy.";
		const facebook = item({ gaps: [reason] });
		const instagram = item({ id: "ig", channel: "INSTAGRAM", gaps: [reason] });
		const blocked = (mates: Publication[]) =>
			footerState(facebook, mates, () => true, true);
		expect(blocked([facebook, instagram])).toMatchObject({
			message: `Nie można jeszcze zaakceptować. ${reason}`,
		});
		expect(
			blocked([
				item({}),
				{ ...instagram, gaps: ["Tekst jest za długi. Najwyżej 2 200 znaków."] },
			]),
		).toMatchObject({
			message:
				"Nie można jeszcze zaakceptować. Tekst jest za długi: IG. Najwyżej 2 200 znaków.",
		});
	});

	it("says that it keeps trying while a problem lasts", () => {
		const error = "Strona z linku nie działa.";
		const early = item({
			status: "APPROVED",
			delivery: { ...waiting, error },
		});
		expect(messageOf(early)).toBe(
			`Termin: czw. 14.01, 10:00. ${error} Planner próbuje dalej, najdłużej do 2 godzin po terminie.`,
		);
	});

	it("warns before a second post wherever sending can start again", () => {
		const doubtful = item({
			status: "APPROVED",
			delivery: { ...waiting, state: "failed", uncertain: true },
		});
		expect(moveResult([approved, doubtful], true)).toContain("drugi raz");
		expect(moveResult([approved], true)).toContain("ruszy sama");
		expect(moveResult([approved], false)).toContain("wyłączone");
		expect(approvalWarning([approved, doubtful])).toContain("drugi raz");
		expect(approvalWarning([doubtful])).toStartWith("Nie wiadomo, czy post");
		expect(approvalWarning([approved])).toBe("");
		expect(retryText(doubtful)).toContain("na Facebooku");
		expect(retryText(approved)).not.toContain("drugi raz");
	});

	it("names the channel whose file is refused", () => {
		const refused = item({
			channel: "INSTAGRAM",
			gaps: ["Brakuje pliku wideo."],
		});
		expect(messageOf(refused)).toContain("Brakuje pliku wideo.");
	});
});

describe("whenLabel", () => {
	it("shows a blog day without an hour", () => {
		expect(whenLabel({ day: "2027-01-12", time: null })).toBe("wt. 12.01");
		expect(whenLabel({ day: null, time: null })).toBe("bez terminu");
	});
});

describe("diffWords", () => {
	it("marks replaced words and rebuilds both versions", () => {
		const parts = diffWords("Policz godziny pracy.", "Policz ludzi i godziny.");
		const side = (skip: string) =>
			parts
				.filter((part) => part.kind !== skip)
				.map((part) => part.text)
				.join("");
		expect(side("added")).toBe("Policz godziny pracy.");
		expect(side("removed")).toBe("Policz ludzi i godziny.");
	});
});
