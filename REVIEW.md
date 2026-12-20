# Review instructions

This is the production CRM of a one-person company: a fork of trycompai/crm with real customer data behind it. The repo
is public.

## Important

A failure here means customer data leaks, is lost or is silently wrong. That is always Important:

- Customer data, a key or a token reaches the repo, a log, an error message, telemetry or the browser.
- An API route, tRPC procedure, REST bridge path or Supabase function works without a session or key check, or a new
  table is readable through the Supabase Data API.
- A migration or query can delete or overwrite rows it should not, or cannot run on a database that already holds data.
- Mailbox sync stops, skips mail or files it twice without anybody seeing it.
- A deal amount, currency or stage is wrong.

Everything else that breaks a real user path is Important too, if you can name the input that breaks it.

## Check every time

These broke before:

- **Sync cursor and state:** the cursor moves past mail the matcher rejects (#14), and a source in `NEEDS_RECONNECT`
  resumes after the account reconnects (#12).
- **Vercel time limit:** a cron tick stops itself before Vercel kills it (#1).
- **Data API:** schema `public` stays closed to the Supabase Data API roles. A new table or grant must not reopen it.
- **Lockfile:** `packageManager` in `package.json` matches the bun version that wrote `bun.lock` (#13).
- **Client components:** a `"use client"` file does not import `@crm/auth` or `@crm/db`.

A bug fix in `apps/api`, `apps/agent` or `packages` comes with a test that fails without the fix.

## Evidence

Cite `file:line` for every finding and describe the input or state that triggers it. Read the code before you claim how
it behaves. If you cannot show the failure, do not report it as Important.

## Skip

- `bun.lock`, `CHANGELOG.md`, `**/generated/**` and `packages/ui/src/components/**`, unless the change breaks the app.
- Anything that `bun run check-types`, `lint` or `lint:slop` reports. CI runs them.
- Code that comes unchanged from an upstream merge, unless it breaks one of the points above.
- Language and comments in `workshift/`: Polish text and comments are allowed there.

## Nits

Style and naming are a Nit. Report five of those at most, and none when there is an Important finding.
