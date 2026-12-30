import { describe, expect, it } from "bun:test";
import {
	diffWords,
	footerState,
	groupCards,
	matesOf,
	type Publication,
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
		revision: 1,
		text: "Tekst",
		previousText: null,
		link: null,
		video: false,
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
		const state = footerState(facebook, both, (one) => one === facebook);
		expect(state).toMatchObject({ kind: "look", next: instagram });
		expect(footerState(facebook, both, () => true)).toMatchObject({
			kind: "approve",
			label: "Akceptuję FB i IG",
			fixing: false,
		});
	});

	it("blocks approval when a channel has no content", () => {
		const empty = item({ channel: "INSTAGRAM", text: "  " });
		expect(footerState(facebook, [facebook, empty], () => true)).toEqual({
			kind: "blocked",
			message: "Nie można jeszcze zaakceptować. Brakuje treści: IG.",
		});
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
		expect(footerState(draft, [draft], () => true)).toMatchObject({
			fixing: true,
		});
	});

	it("never promises automatic publication after approval", () => {
		const approved = item({ status: "APPROVED" });
		expect(footerState(approved, [approved], () => true)).toEqual({
			kind: "approved",
			message: "Zaakceptowane na czw. 14.01, 10:00. Czeka na zaplanowanie.",
		});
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
