import { SESSION_COOKIE_NAME } from "@crm/auth";
import { Controller, Get, Param, Res, StreamableFile } from "@nestjs/common";
import {
	ApiCookieAuth,
	ApiOkResponse,
	ApiOperation,
	ApiParam,
	ApiTags,
} from "@nestjs/swagger";
import type { Response } from "express";
import { PublicationsService } from "./publications.service";

@ApiTags("Publications")
@ApiCookieAuth(SESSION_COOKIE_NAME)
@Controller("api/publications/images")
export class PublicationsController {
	constructor(private readonly publications: PublicationsService) {}

	@Get(":id")
	@ApiOperation({ summary: "Read a publication image" })
	@ApiParam({ name: "id", description: "Image id." })
	@ApiOkResponse({ description: "The image's raw bytes." })
	async read(
		@Param("id") id: string,
		@Res({ passthrough: true }) response: Response,
	) {
		const image = await this.publications.image(id);
		const content = Buffer.from(image.content);

		response.setHeader("Cache-Control", "private, max-age=86400, immutable");
		response.setHeader("Content-Length", content.byteLength.toString());
		response.setHeader("Content-Type", image.mediaType);
		response.setHeader("Content-Disposition", "inline");
		response.setHeader("Cross-Origin-Resource-Policy", "same-site");
		response.setHeader("X-Content-Type-Options", "nosniff");

		return new StreamableFile(content);
	}
}
