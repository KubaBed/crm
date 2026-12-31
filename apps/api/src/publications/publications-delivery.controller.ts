import { timingSafeEqual } from "node:crypto";
import {
	Controller,
	ForbiddenException,
	Headers,
	Logger,
	Post,
	ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
	ApiForbiddenResponse,
	ApiHeader,
	ApiOkResponse,
	ApiOperation,
	ApiServiceUnavailableResponse,
	ApiTags,
} from "@nestjs/swagger";
import { AllowAnonymous } from "@thallesp/nestjs-better-auth";
import type { EnvironmentVariables } from "../config/env.validation";
import { PublicationsDeliveryService } from "./publications-delivery.service";

@ApiTags("Internal: publications")
@ApiHeader({
	name: "authorization",
	description: "`Bearer <CRON_SECRET>`",
	required: true,
})
@ApiForbiddenResponse({ description: "CRON_SECRET did not match." })
@ApiServiceUnavailableResponse({ description: "CRON_SECRET is not set." })
@Controller("internal/publications")
export class PublicationsDeliveryController {
	private readonly logger = new Logger(PublicationsDeliveryController.name);
	private readonly secret: string | undefined;

	constructor(
		private readonly delivery: PublicationsDeliveryService,
		config: ConfigService<EnvironmentVariables, true>,
	) {
		this.secret = config.get("CRON_SECRET", { infer: true });
	}

	@Post("deliver")
	@AllowAnonymous()
	@ApiOperation({ summary: "Publish approved posts that are due" })
	@ApiOkResponse({ description: "How many posts went out, failed or wait." })
	async deliver(@Headers("authorization") authorization?: string) {
		if (!this.secret) {
			this.logger.error({
				message: "CRON_SECRET is not set, refusing to publish.",
			});
			throw new ServiceUnavailableException("Delivery is not configured.");
		}
		if (!sameSecret(authorization ?? "", `Bearer ${this.secret}`)) {
			throw new ForbiddenException();
		}
		return this.delivery.run();
	}
}

function sameSecret(given: string, expected: string): boolean {
	const a = Buffer.from(given);
	const b = Buffer.from(expected);
	return a.length === b.length && timingSafeEqual(a, b);
}
