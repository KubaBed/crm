-- CreateEnum
CREATE TYPE "PublicationChannel" AS ENUM ('BLOG', 'FACEBOOK', 'INSTAGRAM', 'STORY', 'LINKEDIN');

-- CreateEnum
CREATE TYPE "PublicationStatus" AS ENUM ('IDEA', 'DRAFT', 'REVIEW', 'APPROVED', 'SCHEDULED', 'PUBLISHED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "PublicationActor" AS ENUM ('PERSON', 'ASSISTANT');

-- CreateEnum
CREATE TYPE "PublicationEventKind" AS ENUM ('CREATED', 'TEXT_CHANGED', 'MEDIA_CHANGED', 'DATE_CHANGED', 'SUBMITTED', 'SENT_BACK', 'APPROVED', 'APPROVAL_WITHDRAWN', 'MOVED_TO_DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED', 'RESTORED');

-- CreateTable
CREATE TABLE "publicationTopic" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "publicationTopic_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "publication" (
    "id" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "channel" "PublicationChannel" NOT NULL,
    "status" "PublicationStatus" NOT NULL DEFAULT 'DRAFT',
    "plannedAt" TIMESTAMP(3),
    "text" TEXT NOT NULL DEFAULT '',
    "link" TEXT,
    "video" BOOLEAN NOT NULL DEFAULT false,
    "imageId" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "approvedRevision" INTEGER,
    "externalId" TEXT,
    "syncedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "publication_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "publicationComment" (
    "id" TEXT NOT NULL,
    "publicationId" TEXT NOT NULL,
    "actor" "PublicationActor" NOT NULL,
    "authorName" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "quote" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "publicationComment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "publicationEvent" (
    "id" TEXT NOT NULL,
    "publicationId" TEXT NOT NULL,
    "kind" "PublicationEventKind" NOT NULL,
    "actor" "PublicationActor" NOT NULL,
    "authorName" TEXT NOT NULL,
    "previousText" TEXT,
    "fromDate" TIMESTAMP(3),
    "toDate" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "publicationEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "publicationImage" (
    "id" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "mediaType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "content" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "publicationImage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "publicationTopic_slug_key" ON "publicationTopic"("slug");

-- CreateIndex
CREATE INDEX "publication_plannedAt_idx" ON "publication"("plannedAt");

-- CreateIndex
CREATE INDEX "publication_status_idx" ON "publication"("status");

-- CreateIndex
CREATE UNIQUE INDEX "publication_topicId_channel_key" ON "publication"("topicId", "channel");

-- CreateIndex
CREATE INDEX "publicationComment_publicationId_createdAt_idx" ON "publicationComment"("publicationId", "createdAt");

-- CreateIndex
CREATE INDEX "publicationEvent_publicationId_createdAt_idx" ON "publicationEvent"("publicationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "publicationImage_hash_key" ON "publicationImage"("hash");

-- AddForeignKey
ALTER TABLE "publication" ADD CONSTRAINT "publication_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "publicationTopic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "publication" ADD CONSTRAINT "publication_imageId_fkey" FOREIGN KEY ("imageId") REFERENCES "publicationImage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "publicationComment" ADD CONSTRAINT "publicationComment_publicationId_fkey" FOREIGN KEY ("publicationId") REFERENCES "publication"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "publicationEvent" ADD CONSTRAINT "publicationEvent_publicationId_fkey" FOREIGN KEY ("publicationId") REFERENCES "publication"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "publicationTopic" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "publication" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "publicationComment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "publicationEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "publicationImage" ENABLE ROW LEVEL SECURITY;
