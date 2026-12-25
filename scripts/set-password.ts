/**
 * Sets a new password for someone who is locked out. Needs database access, so only
 * the person who runs the server can do this:
 *   npm run user:password -- someone@example.com
 */
import "dotenv/config";
import { createInterface } from "node:readline/promises";
import { hashPassword } from "better-auth/crypto";
import { db } from "@/server/db";

async function main() {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email) throw new Error("Add the account’s email: npm run user:password -- someone@example.com");
  const user = await db.user.findUnique({ where: { email } });
  if (!user) throw new Error(`There is no account for ${email}.`);

  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  const password = (await prompt.question("New password (at least 10 characters): ")).trim();
  prompt.close();
  if (password.length < 10 || password.length > 128) throw new Error("Use 10 to 128 characters. Nothing was changed.");

  const hashed = await hashPassword(password);
  await db.$transaction(async (tx) => {
    const { count } = await tx.account.updateMany({ where: { userId: user.id, providerId: "credential" }, data: { password: hashed } });
    if (!count) await tx.account.create({ data: { userId: user.id, accountId: user.id, providerId: "credential", password: hashed } });
    await tx.session.deleteMany({ where: { userId: user.id } });
  });
  console.log(`Password changed for ${email}. They have been signed out everywhere.`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
