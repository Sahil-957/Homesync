-- CreateEnum
CREATE TYPE "OwnExpenseKind" AS ENUM ('TRANSPORT', 'TRIP', 'FOOD', 'SHOPPING', 'HEALTH', 'PHONE', 'FUN', 'LEARNING', 'GIFTS', 'OTHER');

-- CreateTable
CREATE TABLE "OwnExpense" (
    "id" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "kind" "OwnExpenseKind" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "date" DATE NOT NULL,
    "note" TEXT,
    "trip" TEXT,
    "idempotencyKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OwnExpense_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OwnExpense_memberId_date_idx" ON "OwnExpense"("memberId", "date" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "OwnExpense_memberId_idempotencyKey_key" ON "OwnExpense"("memberId", "idempotencyKey");

-- AddForeignKey
ALTER TABLE "OwnExpense" ADD CONSTRAINT "OwnExpense_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "HouseholdMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;
