import { Module } from "@nestjs/common";
import { TrpcModule } from "../trpc/trpc.module";
import { PublicationsController } from "./publications.controller";
import { PublicationsRouter } from "./publications.router";
import { PublicationsService } from "./publications.service";
import { PublicationsDeliveryController } from "./publications-delivery.controller";
import { PublicationsDeliveryService } from "./publications-delivery.service";
import { PublicationsImportService } from "./publications-import.service";

@Module({
	imports: [TrpcModule],
	controllers: [PublicationsController, PublicationsDeliveryController],
	providers: [
		PublicationsService,
		PublicationsDeliveryService,
		PublicationsImportService,
		PublicationsRouter,
	],
})
export class PublicationsModule {}
