# HomeSync

One place for two people sharing a home to run it together. It works in the browser on a computer or phone, and can be installed as an app.

- **House:** rent with monthly receipts, the electricity meter with an estimate of the next bill, the maid's attendance, cooking and jobs, milk and other deliveries, chores in turns, repairs, and the people to call.
- **Money:** shared expenses, who owes whom, bills, budgets and reports.
- **Kitchen:** tap what to buy, tick it off at the shop, and enter one total. Planned dishes suggest what they need. Exact stock, itemised bills and price history are there for whoever wants them.
- **Just you:** your own spending, such as transport, eating out and trips. Only you can see it.
- **Records:** private documents with every version kept.

The dashboard shows how each part stands today, and lists what is left to set up.

- [Try it on your computer](#try-it-on-your-computer)
- [Put it online](#put-it-online)
- [Backups](#backups)
- [Optional features](#optional-features)
- [Everyday tasks](#everyday-tasks)
- [How it works](#how-it-works)
- [Tests](#tests)
- [Known limits](#known-limits)

## Try it on your computer

You need Node.js 22.12 or newer. You do not need to install a database.

**Windows:** if PowerShell says that running scripts is disabled, type `npm.cmd` instead of `npm` and `npx.cmd` instead of `npx`, or use Command Prompt or Git Bash.

1. Install the packages and create your settings file.

   ```bash
   npm install
   cp .env.example .env
   ```

2. Open `.env` and fill in `AUTH_SECRET` with at least 32 random characters. This prints one:

   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   ```

3. Start the database. Leave it running in its own terminal.

   ```bash
   npm run db:local
   ```

   If it says the port is in use, choose another in `.env`: set `LOCAL_PG_PORT` and change the port in the three database addresses to match.

4. In a second terminal, create the tables and start the app.

   ```bash
   npm run db:deploy
   npm run dev
   ```

5. Open <http://localhost:3000>. The first person to sign up creates the household. After that, sign-up needs an invite link from **Settings**.

### Demo data

To look around with six months of sample records, run `npm run db:seed` **before** anyone signs up. Sign in as `arjun@example.com` or `rohan@example.com` with the password `homesync-demo`.

The seed refuses to run in production, on a database that is not on this computer, or on one that already has accounts. To clear the local database and seed it again, run `npm run db:reset`. **This deletes everything in it.**

## Put it online

The app is built for Vercel, with a Neon database and a private S3-compatible bucket, which Neon can also provide.

### 1. Database (Neon)

**The short way:** let Vercel create it. Do step 3 first. The first deployment stops because there is no database yet. Then open the project’s **Storage** tab, create a Neon database in Singapore, connect it to **Production** only, and redeploy. Vercel adds the addresses itself, as `DATABASE_URL` and `DATABASE_URL_UNPOOLED`, so there is nothing to copy.

**With your own Neon account:** create a project in a region near you (Singapore is close to India). From **Connect**, copy two connection strings:

| Setting | Which one |
| --- | --- |
| `DATABASE_URL` | Pooled. The host contains `-pooler`. |
| `DIRECT_URL` | Direct. The same host without `-pooler`. Only used for migrations. `DATABASE_URL_UNPOOLED` works too. |

### 2. File storage (Neon, or any S3-compatible service)

Neon can keep the files in the same project as the database. [neon.ts](neon.ts) describes a private bucket called `homesync-files`. Link this folder to your project, then create the bucket:

```bash
neon link
neon deploy
```

This writes the live addresses and keys to `.local/neon.env`, which Git ignores. Copy them into these settings:

| Setting | Neon value | Supabase value |
| --- | --- | --- |
| `STORAGE_DRIVER` | `s3` | `s3` |
| `S3_ENDPOINT` | `AWS_ENDPOINT_URL_S3` | `https://<project>.storage.supabase.co/storage/v1/s3` |
| `S3_REGION` | `AWS_REGION` | The region shown beside the endpoint |
| `S3_BUCKET` | `homesync-files` | The name of your bucket |
| `S3_ACCESS_KEY_ID` | `AWS_ACCESS_KEY_ID` | The access key you created |
| `S3_SECRET_ACCESS_KEY` | `AWS_SECRET_ACCESS_KEY` | Its secret |

For Supabase, create the bucket yourself and **leave “Public bucket” off**. Then turn on the S3 connection in the storage settings and create an access key.

Without this, everything else works, but files cannot be uploaded on Vercel because its disk is temporary.

### 3. App (Vercel)

1. Put this folder in a private Git repository and import it in Vercel.
2. Add the environment variables: the ones above, plus `APP_URL` (the full `https://` address), `AUTH_SECRET` and `CRON_SECRET` (two different random values).
3. Add them to **Production** only. Preview deployments also run migrations, so give those their own Neon branch, or turn them off.
4. Deploy. The `vercel-build` script applies database migrations, then builds.
5. Open the site **straight away** and create your account, because the first person to sign up needs no invitation. Then invite the other person from **Settings**.

[vercel.json](vercel.json) runs the app in Singapore, next to the database. If your database is somewhere else, change `regions` to match, or every page will be slow. It also runs the daily job between 6:30 and 7:30 am India time. It creates recurring bills and reminders. If it is ever missed, the first visit of the day does the same work.

### 4. Check it

- `https://<your address>/api/health` answers.
- Upload a document, open it, and copy the file's address. Remove everything after `?` and open that in a private window. It must be refused. If the file opens, the bucket is public, so fix that before uploading anything real.

## Backups

There are two things to back up: the database and the uploaded files. One command saves both:

```bash
npm run backup
```

It only reads from the live site, using the addresses in `.local/neon.env`. It needs `pg_dump` and `pg_restore` from the [PostgreSQL client tools](https://www.postgresql.org/download/), at least as new as your database. If they are not on your PATH, set `PG_TOOLS_DIR` to their folder.

- Copies go to `.local/backups`. Add `-- --to <folder>` to choose another place.
- It keeps every copy from the last 14 days, then one per month for a year. Uploaded files are never deleted from a backup.
- Each uploaded file is compared with the original. If anything fails, the command reports it and shows a notification on Windows.

**Run it every day.** On Windows, create a task in Task Scheduler that runs `node scripts\backup.mjs --to <folder>` in this folder. Then copy the backup folder to another place, such as a cloud drive, so that losing the computer does not lose the backups. They contain your financial records and documents, so keep them private.

**Test it now and then**, for example once a month. This restores the newest copy into a throwaway database on your computer and compares every table and file:

```bash
npm run backup:check -- --from <folder>
```

### Restore

**A recent mistake.** Neon can take the database back to an earlier moment. How far back depends on your plan: 6 hours on the free one. Look under your project’s restore settings.

**From a backup:**

1. Create a **new, empty** Neon project, link this folder to it, and run `neon deploy` to create its bucket. The addresses are written to `.local/neon.env`.
2. Load the newest copy. Add `--dump <name>` for an older one.

   ```bash
   npm run backup:restore -- --from <folder> --env .local/neon.env
   ```

   It refuses a database that is not empty, so it cannot overwrite your live data.
3. Put the new addresses and keys into Vercel, as in [Put it online](#put-it-online), and redeploy. Check the balances and the latest expenses.

For a readable copy, every report under **Reports** can be exported as CSV.

## Optional features

Each one stays hidden or explains itself until its settings are filled in.

| Feature | Settings | How |
| --- | --- | --- |
| Push notifications | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Run `npm run push:keys` once. The subject is `mailto:` and your email. Each person then turns push on in **Settings**, on each device. On an iPhone, add HomeSync to the Home Screen first. |
| Continue with Google | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Create a web OAuth client in Google Cloud with the redirect address `<APP_URL>/api/auth/callback/google`. |
| Password reset by email | `RESEND_API_KEY`, `EMAIL_FROM` | Create a key at resend.com and verify the sender's domain. |
| Open sign-up | `SIGNUP_MODE="open"` | Lets anyone create an account and their own separate household. |

[.env.example](.env.example) describes every setting.

## Everyday tasks

**Install it on a phone.** Android: open the site in Chrome, then **Install app**. iPhone: open it in Safari, then **Share** and **Add to Home Screen**. A connection is needed to use it. Household data is never stored on the device.

**Someone is locked out.** With `DATABASE_URL` in `.env` pointing at the right database, run:

```bash
npm run user:password -- person@example.com
```

It asks for a new password and signs that person out everywhere. The password is visible as you type.

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the app for development |
| `npm run build`, then `npm start` | Builds and runs the production version |
| `npm run db:local` | Runs PostgreSQL from `.local/pgdata` |
| `npm run db:migrate` | Creates a migration after a schema change |
| `npm run db:deploy` | Applies migrations |
| `npm run lint`, `npm run typecheck` | Checks the code |

## How it works

Next.js, React and TypeScript, with PostgreSQL through Prisma, Better Auth for sign-in, and Zod for validation. It is one application, split into modules.

```
prisma/              schema, migrations and demo data
src/app/(auth)       sign in, sign up, password reset
src/app/(app)        one folder per module
src/app/api          sign-in, files, CSV export, daily job, health check
src/components       layout, forms and charts
src/lib              money, dates, units and validation
src/server/actions   what the browser may call
src/server/domain    calculations with no database access
src/server/services  the business rules of each module
tests                unit, database and browser tests
```

### Rules worth knowing

- **Shared and personal.** Totals, budgets and reports count shared expenses only. A personal expense paid by the other person still changes who owes whom.
- **My expenses are private.** They belong to one person and are never split, counted in household totals or shown in the activity log. Nobody else in the household can open them. They are stored in the same database, so whoever runs the site could still read them there, and in its backups. Deleting one removes it for good.
- **Earlier groceries** can be added with their own date. They count in that month, and leave today's list and stock alone.
- **One record, not two.** Purchases, bills, rent, salaries, deliveries and repairs each create their own expense. Edit them where they were recorded, and the expense follows.
- **Settlements** change the balance. They are not spending.
- **Money** is stored as exact decimals and calculated in whole paise. When a split does not divide evenly, the shares still add up to the total.
- **Nothing financial is deleted.** Removing a record hides it from totals and keeps it in the history. The database itself refuses to delete expenses, settlements, purchases, salary payments and delivery payments, or to change the activity log.
- **Duplicates.** Saving the same thing twice asks first. A bill cannot be paid twice, and a recurring bill cannot be created twice for the same period.
- **The maid’s day has two visits**, morning and evening. Each one is half a day in salary and reports. For someone who comes once, choose **Once** under **Visits each day** and one tap marks the whole day.
- **Electricity estimates** use the units since the last bill, spread over as many days as that bill covered. The price of a unit is your own rate if you set one, otherwise the last bill's average. It is a guide, not the exact bill.
- **Deliveries** count the usual quantity every day, so you only mark the days that were different. A new price starts from the day you choose, and earlier days keep the old one. A difference under ₹10 counts as rounding.
- **Chores** up to monthly keep their own day, however late they were done. Longer ones, such as a water filter, count from the day they were done. When you take turns, whoever did it goes to the back of the queue.
- **WhatsApp buttons** open a chat with the message typed in. HomeSync sends nothing itself.
- **Stock** does not go below zero unless you confirm it. Planning a meal uses nothing. Marking it as cooked does.
- **Dates** follow India time, wherever the server is.

### Security

- Every page, action and file checks the session and the household membership on the server. A household ID sent by the browser is never trusted.
- Passwords are hashed with scrypt. Sessions are stored in the database and can be ended. Sign-in attempts are limited by network address, taken from `x-forwarded-for`. Vercel sets this safely. If you host it yourself, make sure your proxy overwrites it.
- Files are recognised by their content, not their name, and open through links that expire after five minutes.
- Pages use a strict Content Security Policy.

### Choices that may surprise you

- **Prisma 7, not 8.** Better Auth's database adapter supports up to version 7.
- **`overrides` in package.json** move two packages used by Prisma's command-line tool to versions without known vulnerabilities. Remove them once Prisma includes those versions.

## Tests

Tests use `TEST_DATABASE_URL`, whose name must contain `test`. **Each run empties it first.** `npm run db:local` creates one. Keep it running.

```bash
npm test                              # calculations and business rules, on a real database
npm run build && npm run test:e2e     # two people using the app in Chrome, computer and phone sizes
```

Browser tests use the Chrome already on your computer. For Edge, set `E2E_BROWSER_CHANNEL=msedge`. Run the two commands one after the other, because they share a database.

## Known limits

- Uploads are limited to 4 MB, because Vercel refuses larger requests. Large photos are made smaller automatically.
- The app does not work offline.
- The maid has no login. Either member records attendance and salary.
- There is no way yet to remove a member from a household, or to permanently delete one.
