"use client";

import { Button } from "@crm/ui/components/button";
import Image from "next/image";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { FILES, toBase64, toJpeg } from "@/lib/publication-files";
import { imageUrl, isLocked, type Publication } from "@/lib/publications";
import type { PublicationActions } from "./use-publication-actions";

export function PublicationMedia({
	item,
	title,
}: {
	item: Publication;
	title: string;
}) {
	if (item.videoId) {
		return (
			<video
				key={item.videoId}
				controls
				muted
				playsInline
				preload="metadata"
				poster={item.imageId ? imageUrl(item.imageId) : undefined}
				src={imageUrl(item.videoId)}
				aria-label={`Wideo: ${title}`}
				className="h-auto w-full"
			/>
		);
	}
	if (!item.imageId) return null;
	return (
		<Image
			src={imageUrl(item.imageId)}
			alt={`Grafika: ${title}`}
			width={720}
			height={720}
			unoptimized
			className="h-auto w-full"
		/>
	);
}

export function PublicationFiles({
	item,
	actions,
}: {
	item: Publication;
	actions: PublicationActions;
}) {
	const image = useRef<HTMLInputElement>(null);
	const video = useRef<HTMLInputElement>(null);
	const [busy, setBusy] = useState(false);

	if (isLocked(item) || item.channel === "BLOG") return null;

	const save = async (
		patch: { imageId: string } | { videoId: string | null },
		message: string,
	) => {
		await actions.update.mutateAsync({
			id: item.id,
			revision: item.revision,
			...patch,
		});
		toast(
			item.status === "APPROVED"
				? `${message} Post znowu czeka na akceptację.`
				: message,
		);
	};

	const run = async (work: () => Promise<void>) => {
		setBusy(true);
		try {
			await work();
		} catch (cause) {
			if (cause instanceof Error) toast.error(cause.message);
		} finally {
			setBusy(false);
		}
	};

	const addImage = (file: File) =>
		run(async () => {
			const { id } = await actions.uploadImage.mutateAsync({
				mediaType: "image/jpeg",
				content: await toBase64(await toJpeg(file)),
			});
			await save(
				{ imageId: id },
				item.videoId || item.video ? "Okładka zapisana." : "Grafika zapisana.",
			);
		});

	const addVideo = (file: File) =>
		run(async () => {
			if (file.size > FILES.videoBytes) {
				throw new Error("Wideo może mieć najwyżej 3 MB.");
			}
			const { id } = await actions.uploadVideo.mutateAsync({
				content: await toBase64(file),
			});
			await save({ videoId: id }, "Wideo zapisane.");
		});

	const picture = item.videoId || item.video ? "okładkę" : "grafikę";

	return (
		<>
			<input
				ref={image}
				type="file"
				accept="image/png,image/jpeg,image/webp"
				aria-label="Plik z grafiką"
				className="hidden"
				onChange={(event) => {
					const file = event.currentTarget.files?.[0];
					event.currentTarget.value = "";
					if (file) void addImage(file);
				}}
			/>
			<input
				ref={video}
				type="file"
				accept="video/mp4"
				aria-label="Plik z wideo"
				className="hidden"
				onChange={(event) => {
					const file = event.currentTarget.files?.[0];
					event.currentTarget.value = "";
					if (file) void addVideo(file);
				}}
			/>
			<Button
				variant="outline"
				size="sm"
				disabled={busy}
				onClick={() => image.current?.click()}
			>
				{item.imageId ? `Zmień ${picture}` : `Dodaj ${picture}`}
			</Button>
			<Button
				variant="outline"
				size="sm"
				disabled={busy}
				onClick={() => video.current?.click()}
			>
				{item.videoId ? "Zmień wideo" : "Dodaj wideo"}
			</Button>
			{item.videoId || item.video ? (
				<Button
					variant="ghost"
					size="sm"
					disabled={busy}
					onClick={() =>
						void run(() => save({ videoId: null }, "Wideo usunięte."))
					}
				>
					Usuń wideo
				</Button>
			) : null}
		</>
	);
}
