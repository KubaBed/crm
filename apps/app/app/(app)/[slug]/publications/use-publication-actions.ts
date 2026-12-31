"use client";

import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import {
	channelNames,
	type PublicationCard,
	whenLabel,
} from "@/lib/publications";
import { useCrmCache } from "@/lib/trpc/cache";
import { useTRPC } from "@/lib/trpc/client";

export type Move = {
	item: PublicationCard;
	day: string | null;
	time: string | null;
};

type Spot = { day: string | null; time: string | null };

export function usePublicationActions() {
	const trpc = useTRPC();
	const cache = useCrmCache();
	const [moved, setMoved] = useState<Record<string, Spot>>({});

	const shared = {
		onSuccess: () => cache.publications(),
		onError: (error: { message: string }) => {
			toast.error(error.message);
			void cache.publications();
		},
	};

	const plan = useMutation(trpc.publications.plan.mutationOptions(shared));
	const approve = useMutation(
		trpc.publications.approve.mutationOptions(shared),
	);
	const withdraw = useMutation(
		trpc.publications.withdraw.mutationOptions(shared),
	);
	const toDraft = useMutation(
		trpc.publications.toDraft.mutationOptions(shared),
	);
	const archive = useMutation(
		trpc.publications.archive.mutationOptions(shared),
	);
	const restore = useMutation(
		trpc.publications.restore.mutationOptions(shared),
	);
	const markPublished = useMutation(
		trpc.publications.markPublished.mutationOptions(shared),
	);
	const retry = useMutation(trpc.publications.retry.mutationOptions(shared));
	const uploadImage = useMutation(
		trpc.publications.uploadImage.mutationOptions(),
	);
	const uploadVideo = useMutation(
		trpc.publications.uploadVideo.mutationOptions(),
	);
	const update = useMutation(trpc.publications.update.mutationOptions(shared));
	const comment = useMutation(
		trpc.publications.comment.mutationOptions(shared),
	);
	const resolve = useMutation(
		trpc.publications.resolveComment.mutationOptions(shared),
	);
	const createDraft = useMutation(
		trpc.publications.createDraft.mutationOptions(shared),
	);
	const addChannels = useMutation(
		trpc.publications.addChannels.mutationOptions(shared),
	);

	const send = (moves: Move[], after?: () => void) => {
		const ids = moves.map((move) => move.item.id);
		setMoved((current) => ({
			...current,
			...Object.fromEntries(
				moves.map(({ item, day, time }) => [item.id, { day, time }]),
			),
		}));
		plan.mutate(
			{
				items: moves.map(({ item, day, time }) => ({
					id: item.id,
					day,
					time,
				})),
			},
			{
				onSuccess: after,
				onSettled: () =>
					setMoved((current) =>
						Object.fromEntries(
							Object.entries(current).filter(([id]) => !ids.includes(id)),
						),
					),
			},
		);
	};

	const back = (moves: Move[]) =>
		moves.map(({ item }) => ({ item, day: item.day, time: item.time }));

	const move = (moves: Move[], follow?: { label: string; moves: Move[] }) => {
		const [first] = moves;
		if (!first) return;
		const names = channelNames(moves.map((entry) => entry.item));

		send(moves, () =>
			toast(
				first.day
					? `${names}: ${whenLabel(first)}.`
					: "Termin zdjęty. Karta jest w kolejce.",
				{
					cancel: follow
						? {
								label: `Przesuń też ${follow.label}`,
								onClick: () =>
									send(follow.moves, () =>
										toast(`Przesunięte też: ${follow.label}.`, {
											action: {
												label: "Cofnij",
												onClick: () => send(back(follow.moves)),
											},
										}),
									),
							}
						: undefined,
					action: { label: "Cofnij", onClick: () => send(back(moves)) },
				},
			),
		);
	};

	return {
		moved,
		move,
		approve,
		withdraw,
		toDraft,
		archive,
		restore,
		markPublished,
		retry,
		uploadImage,
		uploadVideo,
		update,
		comment,
		resolve,
		createDraft,
		addChannels,
	};
}

export type PublicationActions = ReturnType<typeof usePublicationActions>;
