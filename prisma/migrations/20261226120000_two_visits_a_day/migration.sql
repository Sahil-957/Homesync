-- Attendance is marked for each visit, morning and evening, instead of once a day.
CREATE TYPE "AttendanceVisit" AS ENUM ('MORNING', 'EVENING');

ALTER TABLE "HouseholdStaff" ADD COLUMN "visitsPerDay" INTEGER NOT NULL DEFAULT 2;
ALTER TABLE "HouseholdStaff" ADD CONSTRAINT "staff_visits_per_day" CHECK ("visitsPerDay" IN (1, 2));

ALTER TABLE "StaffAttendance" ADD COLUMN "visit" "AttendanceVisit" NOT NULL DEFAULT 'MORNING';
ALTER TABLE "StaffAttendance" ALTER COLUMN "visit" DROP DEFAULT;

DROP INDEX "StaffAttendance_staffId_date_key";
CREATE UNIQUE INDEX "StaffAttendance_staffId_date_visit_key" ON "StaffAttendance"("staffId", "date", "visit");

-- A day marked before this change counted as a whole day, so its evening gets the same mark. Salaries stay the same.
INSERT INTO "StaffAttendance" ("id", "householdId", "staffId", "date", "visit", "status", "notes", "markedById", "createdAt", "updatedAt")
SELECT gen_random_uuid(), "householdId", "staffId", "date", 'EVENING', "status", "notes", "markedById", "createdAt", "updatedAt"
FROM "StaffAttendance";
