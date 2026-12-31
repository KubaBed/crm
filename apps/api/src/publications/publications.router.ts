import { Inject } from "@nestjs/common";
import {
	Ctx,
	Input,
	Mutation,
	Query,
	Router,
	UseMiddlewares,
} from "nestjs-trpc";
import type { AuthedTrpcContext } from "../trpc/context.types";
import { AuthMiddleware } from "../trpc/middlewares/auth.middleware";
import { SessionOnlyMiddleware } from "../trpc/middlewares/session-only.middleware";
import { restMeta } from "../trpc/openapi";
import { authorOf } from "./publication-author";
import {
	type AddChannelsInput,
	type ApproveInput,
	addChannelsInput,
	approveInput,
	type BoardInput,
	boardInput,
	boardOutput,
	type CommentInput,
	type CreateDraftInput,
	commentInput,
	createDraftInput,
	type ImportInput,
	idsInput,
	importInput,
	importOutput,
	markPublishedInput,
	type PlanInput,
	planInput,
	resolveCommentInput,
	retryInput,
	reviewCountOutput,
	rhythmOutput,
	topicInput,
	topicOutput,
	topicRefOutput,
	type UpdateInput,
	type UploadImageInput,
	updateInput,
	uploadImageInput,
	uploadImageOutput,
	uploadVideoInput,
} from "./publications.contracts";
import { PublicationsService } from "./publications.service";
import { PublicationsImportService } from "./publications-import.service";

const TAGS = ["Publications"];

@Router({ alias: "publications" })
@UseMiddlewares(AuthMiddleware)
export class PublicationsRouter {
	constructor(
		@Inject(PublicationsService)
		private readonly publications: PublicationsService,
		@Inject(PublicationsImportService)
		private readonly imports: PublicationsImportService,
	) {}

	@Query({
		input: boardInput,
		output: boardOutput,
		meta: restMeta("GET", "/publications/board", TAGS),
	})
	async board(@Input() input: BoardInput) {
		return this.publications.board(input);
	}

	@Query({
		output: reviewCountOutput,
		meta: restMeta("GET", "/publications/review-count", TAGS),
	})
	async reviewCount() {
		return this.publications.reviewCount();
	}

	@Query({
		output: rhythmOutput,
		meta: restMeta("GET", "/publications/rhythm", TAGS),
	})
	async rhythm() {
		return this.publications.rhythm();
	}

	@Query({
		input: topicInput,
		output: topicOutput,
		meta: restMeta("GET", "/publications/topics/{id}", TAGS),
	})
	async topic(@Ctx() ctx: AuthedTrpcContext, @Input("id") id: string) {
		return this.publications.topic(id, authorOf(ctx));
	}

	@Mutation({
		input: createDraftInput,
		output: topicRefOutput,
		meta: restMeta("POST", "/publications/drafts", TAGS),
	})
	async createDraft(
		@Ctx() ctx: AuthedTrpcContext,
		@Input() input: CreateDraftInput,
	) {
		return this.publications.createDraft(input, authorOf(ctx));
	}

	@Mutation({
		input: addChannelsInput,
		output: topicRefOutput,
		meta: restMeta("POST", "/publications/topics/{topicId}/channels", TAGS),
	})
	async addChannels(
		@Ctx() ctx: AuthedTrpcContext,
		@Input() input: AddChannelsInput,
	) {
		return this.publications.addChannels(input, authorOf(ctx));
	}

	@Mutation({
		input: updateInput,
		output: topicRefOutput,
		meta: restMeta("PATCH", "/publications/{id}", TAGS),
	})
	async update(@Ctx() ctx: AuthedTrpcContext, @Input() input: UpdateInput) {
		return this.publications.update(input, authorOf(ctx));
	}

	@Mutation({
		input: planInput,
		output: topicRefOutput,
		meta: restMeta("POST", "/publications/plan", TAGS),
	})
	async plan(@Ctx() ctx: AuthedTrpcContext, @Input() input: PlanInput) {
		return this.publications.plan(input, authorOf(ctx));
	}

	@Mutation({
		input: idsInput,
		output: topicRefOutput,
		meta: restMeta("POST", "/publications/submit", TAGS),
	})
	async submit(@Ctx() ctx: AuthedTrpcContext, @Input("ids") ids: string[]) {
		return this.publications.submit(ids, authorOf(ctx));
	}

	@Mutation({
		input: approveInput,
		output: topicRefOutput,
		meta: restMeta("POST", "/publications/approve", TAGS),
	})
	@UseMiddlewares(SessionOnlyMiddleware)
	async approve(@Ctx() ctx: AuthedTrpcContext, @Input() input: ApproveInput) {
		return this.publications.approve(input, authorOf(ctx));
	}

	@Mutation({
		input: idsInput,
		output: topicRefOutput,
		meta: restMeta("POST", "/publications/withdraw", TAGS),
	})
	@UseMiddlewares(SessionOnlyMiddleware)
	async withdraw(@Ctx() ctx: AuthedTrpcContext, @Input("ids") ids: string[]) {
		return this.publications.withdraw(ids, authorOf(ctx));
	}

	@Mutation({
		input: markPublishedInput,
		output: topicRefOutput,
		meta: restMeta("POST", "/publications/{id}/published", TAGS),
	})
	@UseMiddlewares(SessionOnlyMiddleware)
	async markPublished(@Ctx() ctx: AuthedTrpcContext, @Input("id") id: string) {
		return this.publications.markPublished(id, authorOf(ctx));
	}

	@Mutation({
		input: retryInput,
		output: topicRefOutput,
		meta: restMeta("POST", "/publications/{id}/retry", TAGS),
	})
	@UseMiddlewares(SessionOnlyMiddleware)
	async retry(@Ctx() ctx: AuthedTrpcContext, @Input("id") id: string) {
		return this.publications.retry(id, authorOf(ctx));
	}

	@Mutation({
		input: idsInput,
		output: topicRefOutput,
		meta: restMeta("POST", "/publications/to-draft", TAGS),
	})
	async toDraft(@Ctx() ctx: AuthedTrpcContext, @Input("ids") ids: string[]) {
		return this.publications.toDraft(ids, authorOf(ctx));
	}

	@Mutation({
		input: idsInput,
		output: topicRefOutput,
		meta: restMeta("POST", "/publications/archive", TAGS),
	})
	async archive(@Ctx() ctx: AuthedTrpcContext, @Input("ids") ids: string[]) {
		return this.publications.archive(ids, authorOf(ctx));
	}

	@Mutation({
		input: idsInput,
		output: topicRefOutput,
		meta: restMeta("POST", "/publications/restore", TAGS),
	})
	async restore(@Ctx() ctx: AuthedTrpcContext, @Input("ids") ids: string[]) {
		return this.publications.restore(ids, authorOf(ctx));
	}

	@Mutation({
		input: commentInput,
		output: topicRefOutput,
		meta: restMeta("POST", "/publications/{id}/comments", TAGS),
	})
	async comment(@Ctx() ctx: AuthedTrpcContext, @Input() input: CommentInput) {
		return this.publications.comment(input, authorOf(ctx));
	}

	@Mutation({
		input: resolveCommentInput,
		output: topicRefOutput,
		meta: restMeta("PATCH", "/publications/comments/{id}", TAGS),
	})
	async resolveComment(
		@Input("id") id: string,
		@Input("resolved") resolved: boolean,
	) {
		return this.publications.resolveComment(id, resolved);
	}

	@Mutation({
		input: uploadImageInput,
		output: uploadImageOutput,
		meta: restMeta("POST", "/publications/images", TAGS),
	})
	async uploadImage(@Input() input: UploadImageInput) {
		return this.publications.uploadImage(input);
	}

	@Mutation({
		input: uploadVideoInput,
		output: uploadImageOutput,
		meta: restMeta("POST", "/publications/videos", TAGS),
	})
	async uploadVideo(@Input("content") content: string) {
		return this.publications.uploadVideo(content);
	}

	@Mutation({
		input: importInput,
		output: importOutput,
		meta: restMeta("POST", "/publications/import", TAGS),
	})
	async import(@Ctx() ctx: AuthedTrpcContext, @Input() input: ImportInput) {
		return this.imports.run(input, authorOf(ctx));
	}
}
