import { Module } from "@nestjs/common";
import { TrpcModule } from "../trpc/trpc.module";
import { PublicationsController } from "./publications.controller";
import { PublicationsRouter } from "./publications.router";
import { PublicationsService } from "./publications.service";
import { PublicationsImportService } from "./publications-import.service";

@Module({
	imports: [TrpcModule],
	controllers: [PublicationsController],
	providers: [
		PublicationsService,
		PublicationsImportService,
		PublicationsRouter,
	],
})
export class PublicationsModule {}
