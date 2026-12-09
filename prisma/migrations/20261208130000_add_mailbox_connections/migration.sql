-- Per-advisor OAuth mailbox connections used to create branded drafts.
CREATE TABLE "MailboxConnection" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "accessToken" TEXT NOT NULL,
    "refreshToken" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "scope" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MailboxConnection_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MailboxConnection_userId_provider_key" ON "MailboxConnection"("userId", "provider");
CREATE INDEX "MailboxConnection_userId_idx" ON "MailboxConnection"("userId");

ALTER TABLE "MailboxConnection" ADD CONSTRAINT "MailboxConnection_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
