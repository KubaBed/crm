"use client";

import Close from "@carbon/icons-react/es/Close";
import { Button } from "@crm/ui/components/button";
import { Checkbox } from "@crm/ui/components/checkbox";
import {
	Field,
	FieldDescription,
	FieldError,
	FieldGroup,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from "@crm/ui/components/field";
import { Icon } from "@crm/ui/components/icon";
import { Input } from "@crm/ui/components/input";
import { Textarea } from "@crm/ui/components/textarea";
import { type FormEvent, useState } from "react";
import {
	addDays,
	CHANNEL_LABEL,
	CHANNELS,
	type Channel,
	DEFAULT_TIME,
} from "@/lib/publications";
import type { PublicationActions } from "./use-publication-actions";

export function NewDraftForm({
	day,
	today,
	actions,
	onClose,
	onCreated,
}: {
	day: string | null;
	today: string;
	actions: PublicationActions;
	onClose: () => void;
	onCreated: (topicId: string, channel: Channel) => void;
}) {
	const [channels, setChannels] = useState<Channel[]>([
		"FACEBOOK",
		"INSTAGRAM",
	]);
	const [error, setError] = useState<string | null>(null);

	const submit = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const data = new FormData(event.currentTarget);
		const title = String(data.get("title") ?? "").trim();
		const [first] = CHANNELS.filter((channel) => channels.includes(channel));
		if (!title) return setError("Wpisz temat.");
		if (!first) return setError("Wybierz co najmniej jeden kanał.");
		setError(null);
		actions.createDraft.mutate(
			{
				title,
				channels,
				day: String(data.get("day") ?? "") || null,
				time: String(data.get("time") ?? "") || null,
				brief: String(data.get("brief") ?? "").trim() || undefined,
			},
			{ onSuccess: ({ topicId }) => onCreated(topicId, first) },
		);
	};

	return (
		<>
			<div className="flex items-center justify-between gap-3 border-b px-4 py-2">
				<h2 className="font-medium text-base">Nowy szkic</h2>
				<Button
					variant="ghost"
					size="icon"
					aria-label="Zamknij formularz"
					onClick={onClose}
				>
					<Icon icon={Close} />
				</Button>
			</div>
			<form
				noValidate
				onSubmit={submit}
				className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4"
			>
				<FieldGroup>
					<Field>
						<FieldLabel htmlFor="draft-title">Temat</FieldLabel>
						<Input
							id="draft-title"
							name="title"
							maxLength={160}
							autoComplete="off"
						/>
					</Field>
					<FieldSet>
						<FieldLegend variant="label">Kanały</FieldLegend>
						<div className="flex flex-wrap gap-x-4 gap-y-2">
							{CHANNELS.map((channel) => (
								<Field key={channel} orientation="horizontal" className="w-fit">
									<Checkbox
										id={`draft-${channel}`}
										checked={channels.includes(channel)}
										onCheckedChange={(checked) =>
											setChannels((current) =>
												checked === true
													? [...current, channel]
													: current.filter((entry) => entry !== channel),
											)
										}
									/>
									<FieldLabel htmlFor={`draft-${channel}`}>
										{CHANNEL_LABEL[channel]}
									</FieldLabel>
								</Field>
							))}
						</div>
					</FieldSet>
					<FieldSet>
						<FieldLegend variant="label">
							Termin (możesz ustawić później)
						</FieldLegend>
						<div className="flex gap-2">
							<Input
								type="date"
								name="day"
								aria-label="Data"
								min={addDays(today, 1)}
								defaultValue={day ?? ""}
							/>
							<Input
								type="time"
								name="time"
								aria-label="Godzina"
								defaultValue={DEFAULT_TIME}
							/>
						</div>
					</FieldSet>
					<Field>
						<FieldLabel htmlFor="draft-brief">Wskazówki dla Claude</FieldLabel>
						<Textarea
							id="draft-brief"
							name="brief"
							rows={5}
							maxLength={4000}
							placeholder="O czym ma być post, dla kogo i z jakim linkiem"
						/>
						<FieldDescription>
							Claude napisze tekst, gdy poprosisz go o to w sesji.
						</FieldDescription>
					</Field>
				</FieldGroup>
				{error ? <FieldError>{error}</FieldError> : null}
				<Button
					type="submit"
					size="lg"
					disabled={actions.createDraft.isPending}
				>
					Dodaj szkic
				</Button>
			</form>
		</>
	);
}
