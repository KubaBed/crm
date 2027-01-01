import { SESSION_COOKIE_NAME } from "@crm/auth";
import {
	Controller,
	Get,
	Headers,
	Param,
	ParseEnumPipe,
	Res,
	StreamableFile,
} from "@nestjs/common";
import {
	ApiCookieAuth,
	ApiOkResponse,
	ApiOperation,
	ApiParam,
	ApiTags,
} from "@nestjs/swagger";
import { AllowAnonymous } from "@thallesp/nestjs-better-auth";
import type { Response } from "express";
import { PublicationsService } from "./publications.service";
import {
	type FileKind,
	PublicationsDeliveryService,
} from "./publications-delivery.service";

const FILE_KIND = { image: "image", video: "video" } as const;

type StoredFile = { mediaType: string; content: Uint8Array };

@ApiTags("Publications")
@Controller("api/publications")
export class PublicationsController {
	constructor(
		private readonly publications: PublicationsService,
		private readonly delivery: PublicationsDeliveryService,
	) {}

	@Get("images/:id")
	@ApiCookieAuth(SESSION_COOKIE_NAME)
	@ApiOperation({ summary: "Read a publication image or video" })
	@ApiParam({ name: "id", description: "File id." })
	@ApiOkResponse({ description: "The file's raw bytes." })
	async read(
		@Param("id") id: string,
		@Headers("range") range: string | undefined,
		@Res({ passthrough: true }) response: Response,
	) {
		const file = await this.publications.image(id);
		response.setHeader("Cache-Control", "private, max-age=86400, immutable");
		response.setHeader("Cross-Origin-Resource-Policy", "same-site");
		return stream(file, range, response);
	}

	@Get("files/:token/:kind")
	@AllowAnonymous()
	@ApiOperation({ summary: "Hand a file to Meta while its post goes out" })
	@ApiParam({ name: "token", description: "Random token of one delivery." })
	@ApiParam({ name: "kind", enum: FILE_KIND })
	@ApiOkResponse({ description: "The file's raw bytes." })
	async handOver(
		@Param("token") token: string,
		@Param("kind", new ParseEnumPipe(FILE_KIND)) kind: FileKind,
		@Headers("range") range: string | undefined,
		@Res({ passthrough: true }) response: Response,
	) {
		const file = await this.delivery.file(token, kind);
		response.setHeader("Cache-Control", "no-store");
		response.setHeader("X-Robots-Tag", "noindex");
		return stream(file, range, response);
	}
}

function stream(
	file: StoredFile,
	range: string | undefined,
	response: Response,
): StreamableFile {
	const content = Buffer.from(file.content);
	const size = content.byteLength;
	response.setHeader("Accept-Ranges", "bytes");
	response.setHeader("Content-Type", file.mediaType);
	response.setHeader("Content-Disposition", "inline");
	response.setHeader("X-Content-Type-Options", "nosniff");

	const match = /^bytes=(\d+)-(\d*)$/.exec(range ?? "");
	const start = Number(match?.[1] ?? 0);
	const end = Math.min(match?.[2] ? Number(match[2]) : size - 1, size - 1);
	if (!match || start >= size || end < start) {
		response.setHeader("Content-Length", size.toString());
		return new StreamableFile(content);
	}
	response.status(206);
	response.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
	response.setHeader("Content-Length", (end - start + 1).toString());
	return new StreamableFile(content.subarray(start, end + 1));
}
