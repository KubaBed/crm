"use client";

import Copy from "@carbon/icons-react/es/Copy";
import Edit from "@carbon/icons-react/es/Edit";
import { Button } from "@crm/ui/components/button";
import { Icon } from "@crm/ui/components/icon";
import { Markdown } from "@crm/ui/components/markdown";
import { Textarea } from "@crm/ui/components/textarea";
import { cn } from "@crm/ui/lib/utils";
import { useState } from "react";
import { toast } from "sonner";
import { plural } from "@/lib/plural";
import {
	diffWords,
	isLocked,
	type Publication,
	whenLabel,
} from "@/lib/publications";
import { PublicationFiles, PublicationMedia } from "./publication-files";
import type { PublicationActions } from "./use-publication-actions";

const MIN_QUOTE = 3;
const MAX_QUOTE = 220;

export function PublicationPreview({
	item,
	title,
	actions,
	onQuote,
}: {
	item: Publication;
	title: string;
	actions: PublicationActions;
	onQuote: (quote: string) => void;
}) {
	const [editing, setEditing] = useState(false);
	const [comparing, setComparing] = useState(false);
	const [unfolded, setUnfolded] = useState(false);

	const quote = () => {
		const selected = window.getSelection()?.toString().trim() ?? "";
		if (selected.length < MIN_QUOTE) return;
		onQuote(
			selected.length > MAX_QUOTE
				? `${selected.slice(0, MAX_QUOTE)}…`
				: selected,
		);
	};

	const picture =
		item.imageId || item.videoId ? (
			<PublicationMedia item={item} title={title} />
		) : null;

	if (item.channel === "STORY") {
		return (
			<div className="flex flex-col gap-2">
				{picture ? (
					<div className="mx-auto w-full max-w-56 overflow-hidden rounded-lg border">
						{picture}
					</div>
				) : (
					<p className="text-muted-foreground text-sm">
						Brakuje grafiki albo wideo do Story.
					</p>
				)}
				<div className="flex flex-wrap gap-2">
					<PublicationFiles item={item} actions={actions} />
				</div>
			</div>
		);
	}

	if (item.channel === "BLOG") {
		return (
			<div className="overflow-hidden rounded-lg border">
				{picture}
				{item.text ? (
					<>
						<article
							onPointerUp={quote}
							className={cn("p-4", !unfolded && "max-h-80 overflow-hidden")}
						>
							<Markdown className="text-sm/6">{item.text}</Markdown>
						</article>
						<div className="flex flex-wrap gap-2 border-t p-2">
							<Button
								variant="ghost"
								size="sm"
								onClick={() => setUnfolded(!unfolded)}
							>
								{unfolded ? "Zwiń wpis" : "Pokaż cały wpis"}
							</Button>
							{item.status === "PUBLISHED" && item.link ? (
								<Button variant="ghost" size="sm" asChild>
									<a href={item.link} target="_blank" rel="noopener noreferrer">
										Otwórz wpis na blogu
									</a>
								</Button>
							) : null}
						</div>
					</>
				) : (
					<p className="p-4 text-muted-foreground text-sm">
						Wpis nie ma jeszcze treści.
					</p>
				)}
			</div>
		);
	}

	if (editing) {
		return (
			<TextEditor
				item={item}
				actions={actions}
				onClose={() => setEditing(false)}
			/>
		);
	}

	const text = item.text ? (
		<div
			onPointerUp={quote}
			className="whitespace-pre-wrap p-4 text-sm/6 wrap-break-word"
		>
			{comparing && item.previousText
				? diffWords(item.previousText, item.text).map((part, index) => {
						const key = `${index}-${part.kind}`;
						if (part.kind === "same") return <span key={key}>{part.text}</span>;
						return part.kind === "added" ? (
							<ins key={key} className="bg-primary/30 no-underline">
								{part.text}
							</ins>
						) : (
							<del key={key} className="text-muted-foreground">
								{part.text}
							</del>
						);
					})
				: item.text}
		</div>
	) : (
		<p className="p-4 text-muted-foreground text-sm">
			Post nie ma jeszcze tekstu.
		</p>
	);

	const copy = () =>
		navigator.clipboard.writeText(item.text).then(
			() => toast("Tekst skopiowany."),
			() => toast.error("Nie udało się skopiować. Zaznacz tekst ręcznie."),
		);

	return (
		<div className="flex flex-col gap-2">
			<div className="overflow-hidden rounded-lg border">
				<p className="border-b px-4 py-2 text-muted-foreground text-xs">
					<span className="font-medium text-foreground">Workshift</span>,{" "}
					{whenLabel(item)}
				</p>
				{item.channel === "INSTAGRAM" ? picture : null}
				{text}
				{item.channel === "INSTAGRAM" ? null : picture}
				{item.linkLine ? (
					<p className="border-t px-4 py-2 text-muted-foreground text-xs wrap-anywhere">
						{item.channel === "INSTAGRAM"
							? "Komentarz pod postem: "
							: "Na końcu posta: "}
						{item.linkLine}
					</p>
				) : null}
			</div>
			{item.video && !item.videoId ? (
				<p className="text-muted-foreground text-xs">
					To post wideo. Tu widać okładkę.
				</p>
			) : null}
			<div className="flex flex-wrap gap-2">
				{isLocked(item) ? null : (
					<Button variant="outline" size="sm" onClick={() => setEditing(true)}>
						<Icon icon={Edit} data-icon="inline-start" />
						Edytuj tekst
					</Button>
				)}
				{item.previousText && !isLocked(item) ? (
					<Button
						variant="outline"
						size="sm"
						aria-pressed={comparing}
						onClick={() => setComparing(!comparing)}
					>
						{comparing ? "Ukryj zmiany" : "Pokaż zmiany"}
					</Button>
				) : null}
				{item.channel === "LINKEDIN" && item.text ? (
					<Button variant="outline" size="sm" onClick={() => void copy()}>
						<Icon icon={Copy} data-icon="inline-start" />
						Skopiuj tekst
					</Button>
				) : null}
				<PublicationFiles item={item} actions={actions} />
			</div>
		</div>
	);
}

function TextEditor({
	item,
	actions,
	onClose,
}: {
	item: Publication;
	actions: PublicationActions;
	onClose: () => void;
}) {
	const [text, setText] = useState(item.text);
	const [revision] = useState(item.revision);

	const save = () => {
		if (text.trim() === item.text) return onClose();
		actions.update.mutate(
			{ id: item.id, revision, text: text.trim() },
			{
				onSuccess: () => {
					onClose();
					toast(
						item.status === "APPROVED"
							? "Tekst zapisany. Post znowu czeka na akceptację."
							: "Tekst zapisany.",
					);
				},
			},
		);
	};

	return (
		<div className="flex flex-col gap-2">
			<Textarea
				aria-label="Tekst posta"
				rows={14}
				value={text}
				onChange={(event) => setText(event.target.value)}
			/>
			<div className="flex flex-wrap items-center gap-2">
				<Button onClick={save} disabled={actions.update.isPending}>
					Zapisz tekst
				</Button>
				<Button variant="outline" onClick={onClose}>
					Anuluj
				</Button>
				<span className="text-muted-foreground text-xs tabular-nums">
					{plural(text.length, "znak", "znaki", "znaków")}
				</span>
			</div>
			{item.status === "APPROVED" ? (
				<p className="text-muted-foreground text-xs">
					Po zmianie tekstu post znowu będzie czekał na Twoją akceptację.
				</p>
			) : null}
		</div>
	);
}
