-- AlterTable
ALTER TABLE "ShoppingListItem" ADD COLUMN     "expenseId" UUID;

-- CreateIndex
CREATE INDEX "ShoppingListItem_expenseId_idx" ON "ShoppingListItem"("expenseId");

-- AddForeignKey
ALTER TABLE "ShoppingListItem" ADD CONSTRAINT "ShoppingListItem_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE SET NULL ON UPDATE CASCADE;
