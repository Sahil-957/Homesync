-- Electricity meter readings, the maid's jobs, daily deliveries, chores and house contacts.
-- Only adds tables and columns. Nothing already recorded changes.
-- CreateEnum
CREATE TYPE "DeliveryKind" AS ENUM ('MILK', 'WATER', 'NEWSPAPER', 'TIFFIN', 'LAUNDRY', 'OTHER');

-- CreateEnum
CREATE TYPE "ChoreFrequency" AS ENUM ('ONCE', 'DAILY', 'WEEKLY', 'FORTNIGHTLY', 'MONTHLY', 'BIMONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY');

-- AlterEnum
ALTER TYPE "ExpenseSource" ADD VALUE 'DELIVERY';

-- AlterTable
ALTER TABLE "Household" ADD COLUMN     "electricityFixed" DECIMAL(12,2),
ADD COLUMN     "electricityRate" DECIMAL(8,2),
ADD COLUMN     "setupHiddenAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "HouseholdStaff" ADD COLUMN     "cooks" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "MeterReading" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "reading" DECIMAL(12,2) NOT NULL,
    "newMeter" BOOLEAN NOT NULL DEFAULT false,
    "notedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MeterReading_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffDuty" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "staffId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "visits" "AttendanceVisit"[],
    "weekdays" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StaffDuty_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffDutyLog" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "dutyId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "visit" "AttendanceVisit" NOT NULL,
    "markedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StaffDutyLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Delivery" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "kind" "DeliveryKind" NOT NULL,
    "name" TEXT NOT NULL,
    "unitName" TEXT NOT NULL,
    "vendorName" TEXT,
    "vendorPhone" TEXT,
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Delivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeliveryTerm" (
    "id" UUID NOT NULL,
    "deliveryId" UUID NOT NULL,
    "from" DATE NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL,
    "unitPrice" DECIMAL(12,2) NOT NULL,
    "weekdays" INTEGER[] DEFAULT ARRAY[]::INTEGER[],

    CONSTRAINT "DeliveryTerm_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeliveryEntry" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "deliveryId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeliveryEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeliveryPayment" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "deliveryId" UUID NOT NULL,
    "month" DATE NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "paidOn" DATE NOT NULL,
    "paidById" UUID NOT NULL,
    "paymentMethod" "PaymentMethod" NOT NULL,
    "expenseId" UUID NOT NULL,
    "idempotencyKey" TEXT,
    "voidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeliveryPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Chore" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "notes" TEXT,
    "frequency" "ChoreFrequency" NOT NULL,
    "nextDue" DATE NOT NULL,
    "assignedToId" UUID,
    "takeTurns" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Chore_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChoreLog" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "choreId" UUID NOT NULL,
    "doneOn" DATE NOT NULL,
    "doneById" UUID NOT NULL,
    "wasDue" DATE NOT NULL,
    "wasTurnOfId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChoreLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HouseContact" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HouseContact_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MeterReading_householdId_date_key" ON "MeterReading"("householdId", "date");

-- CreateIndex
CREATE INDEX "StaffDuty_staffId_active_idx" ON "StaffDuty"("staffId", "active");

-- CreateIndex
CREATE INDEX "StaffDutyLog_householdId_date_idx" ON "StaffDutyLog"("householdId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "StaffDutyLog_dutyId_date_visit_key" ON "StaffDutyLog"("dutyId", "date", "visit");

-- CreateIndex
CREATE INDEX "Delivery_householdId_idx" ON "Delivery"("householdId");

-- CreateIndex
CREATE UNIQUE INDEX "DeliveryTerm_deliveryId_from_key" ON "DeliveryTerm"("deliveryId", "from");

-- CreateIndex
CREATE UNIQUE INDEX "DeliveryEntry_deliveryId_date_key" ON "DeliveryEntry"("deliveryId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "DeliveryPayment_expenseId_key" ON "DeliveryPayment"("expenseId");

-- CreateIndex
CREATE INDEX "DeliveryPayment_deliveryId_month_idx" ON "DeliveryPayment"("deliveryId", "month");

-- CreateIndex
CREATE UNIQUE INDEX "DeliveryPayment_householdId_idempotencyKey_key" ON "DeliveryPayment"("householdId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "Chore_householdId_active_nextDue_idx" ON "Chore"("householdId", "active", "nextDue");

-- CreateIndex
CREATE INDEX "ChoreLog_choreId_createdAt_idx" ON "ChoreLog"("choreId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "HouseContact_householdId_idx" ON "HouseContact"("householdId");

-- AddForeignKey
ALTER TABLE "MeterReading" ADD CONSTRAINT "MeterReading_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeterReading" ADD CONSTRAINT "MeterReading_notedById_fkey" FOREIGN KEY ("notedById") REFERENCES "HouseholdMember"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffDuty" ADD CONSTRAINT "StaffDuty_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffDuty" ADD CONSTRAINT "StaffDuty_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "HouseholdStaff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffDutyLog" ADD CONSTRAINT "StaffDutyLog_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffDutyLog" ADD CONSTRAINT "StaffDutyLog_dutyId_fkey" FOREIGN KEY ("dutyId") REFERENCES "StaffDuty"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffDutyLog" ADD CONSTRAINT "StaffDutyLog_markedById_fkey" FOREIGN KEY ("markedById") REFERENCES "HouseholdMember"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Delivery" ADD CONSTRAINT "Delivery_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryTerm" ADD CONSTRAINT "DeliveryTerm_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "Delivery"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryEntry" ADD CONSTRAINT "DeliveryEntry_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryEntry" ADD CONSTRAINT "DeliveryEntry_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "Delivery"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryPayment" ADD CONSTRAINT "DeliveryPayment_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryPayment" ADD CONSTRAINT "DeliveryPayment_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "Delivery"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryPayment" ADD CONSTRAINT "DeliveryPayment_paidById_fkey" FOREIGN KEY ("paidById") REFERENCES "HouseholdMember"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryPayment" ADD CONSTRAINT "DeliveryPayment_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Chore" ADD CONSTRAINT "Chore_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Chore" ADD CONSTRAINT "Chore_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "HouseholdMember"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChoreLog" ADD CONSTRAINT "ChoreLog_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChoreLog" ADD CONSTRAINT "ChoreLog_choreId_fkey" FOREIGN KEY ("choreId") REFERENCES "Chore"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChoreLog" ADD CONSTRAINT "ChoreLog_doneById_fkey" FOREIGN KEY ("doneById") REFERENCES "HouseholdMember"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChoreLog" ADD CONSTRAINT "ChoreLog_wasTurnOfId_fkey" FOREIGN KEY ("wasTurnOfId") REFERENCES "HouseholdMember"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HouseContact" ADD CONSTRAINT "HouseContact_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ───────────── Integrity rules that Prisma cannot express ─────────────

ALTER TABLE "Household" ADD CONSTRAINT "electricity_rate_positive" CHECK ("electricityRate" > 0);
ALTER TABLE "Household" ADD CONSTRAINT "electricity_fixed_non_negative" CHECK ("electricityFixed" >= 0);
ALTER TABLE "MeterReading" ADD CONSTRAINT "meter_reading_non_negative" CHECK ("reading" >= 0);
ALTER TABLE "DeliveryTerm" ADD CONSTRAINT "delivery_term_non_negative" CHECK ("quantity" >= 0 AND "unitPrice" >= 0);
ALTER TABLE "DeliveryEntry" ADD CONSTRAINT "delivery_entry_non_negative" CHECK ("quantity" >= 0);
ALTER TABLE "DeliveryPayment" ADD CONSTRAINT "delivery_payment_positive" CHECK ("amount" > 0);

-- Like other payments, these can be voided but not deleted.
CREATE TRIGGER delivery_payment_no_delete BEFORE DELETE ON "DeliveryPayment"
  FOR EACH ROW EXECUTE FUNCTION homesync_reject_change();
