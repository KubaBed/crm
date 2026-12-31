export const FILES = {
	imageBytes: 1024 * 1024,
	videoBytes: 3 * 1024 * 1024,
	longestSide: 1920,
	qualities: [0.92, 0.85, 0.75, 0.6],
} as const;

export async function toJpeg(file: File): Promise<Blob> {
	const picture = await createImageBitmap(file).catch(() => null);
	if (!picture) throw new Error("Nie udało się odczytać tej grafiki.");

	const scale = Math.min(
		1,
		FILES.longestSide / Math.max(picture.width, picture.height),
	);
	const canvas = document.createElement("canvas");
	canvas.width = Math.round(picture.width * scale);
	canvas.height = Math.round(picture.height * scale);
	const context = canvas.getContext("2d");
	if (!context) throw new Error("Nie udało się przygotować grafiki.");
	context.fillStyle = "#ffffff";
	context.fillRect(0, 0, canvas.width, canvas.height);
	context.drawImage(picture, 0, 0, canvas.width, canvas.height);

	for (const quality of FILES.qualities) {
		const blob = await new Promise<Blob | null>((resolve) =>
			canvas.toBlob(resolve, "image/jpeg", quality),
		);
		if (blob && blob.size <= FILES.imageBytes) return blob;
	}
	throw new Error("Grafika jest za duża. Zmniejsz ją i dodaj ponownie.");
}

export function toBase64(blob: Blob): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onerror = () => reject(new Error("Nie udało się odczytać pliku."));
		reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
		reader.readAsDataURL(blob);
	});
}
