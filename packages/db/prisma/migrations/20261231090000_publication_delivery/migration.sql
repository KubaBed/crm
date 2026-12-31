-- CreateEnum
CREATE TYPE "PublicationDeliveryState" AS ENUM ('WAITING', 'PREPARING', 'READY', 'SENDING', 'CONFIRMING', 'SENT', 'FAILED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "PublicationEventKind" ADD VALUE 'DELIVERED';
ALTER TYPE "PublicationEventKind" ADD VALUE 'DELIVERY_FAILED';
ALTER TYPE "PublicationEventKind" ADD VALUE 'DELIVERY_RETRIED';

-- AlterTable
ALTER TABLE "publication" ADD COLUMN     "videoId" TEXT;

-- CreateTable
CREATE TABLE "publicationDelivery" (
    "id" TEXT NOT NULL,
    "publicationId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "state" "PublicationDeliveryState" NOT NULL DEFAULT 'WAITING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3),
    "leaseUntil" TIMESTAMP(3),
    "containerId" TEXT,
    "postId" TEXT,
    "permalink" TEXT,
    "error" TEXT,
    "uncertain" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "fileToken" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "publicationDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "publicationDelivery_publicationId_key" ON "publicationDelivery"("publicationId");

-- CreateIndex
CREATE UNIQUE INDEX "publicationDelivery_fileToken_key" ON "publicationDelivery"("fileToken");

-- CreateIndex
CREATE INDEX "publicationDelivery_state_idx" ON "publicationDelivery"("state");

-- AddForeignKey
ALTER TABLE "publication" ADD CONSTRAINT "publication_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "publicationImage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "publicationDelivery" ADD CONSTRAINT "publicationDelivery_publicationId_fkey" FOREIGN KEY ("publicationId") REFERENCES "publication"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "publicationDelivery" ENABLE ROW LEVEL SECURITY;
