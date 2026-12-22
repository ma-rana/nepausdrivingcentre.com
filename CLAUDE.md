# CLAUDE.md: Nepaus Driving Centre (driving school system by Top Solves)

> Read every session. Keep it short and current. Documents live ONLY in
> `../nepausdrivingcentre-template/docs`. Code lives ONLY in `nepausdrivingcentre.com`.
> Do not create documents in the code folder, apart from README.md and this file.

## What this is
One system for many driving schools. School 1 is Nepaus Driving Centre: branches in Perth and
Melbourne, 2 to 3 instructors, about 10 students. Students book lessons with **their own assigned
instructor**, in that instructor's own car, and pay with **credits**.

Before working on a part, read its document (table in START_HERE.md). Check DECISIONS.md first.

## Stack
TypeScript strict everywhere, one npm workspaces repository:
- `apps/mobile`: Expo. One app for students and instructors; one build per school.
- `apps/web`: Next.js. Owner portal, admin portals, school account page.
- `apps/api`: NestJS API, and the worker (same code, second process).
- `packages/shared`: rules and Zod contracts used by all three.
- PostgreSQL 16 or newer, Prisma 7, pg-boss for jobs, Stripe Connect. One VPS: systemd services behind Nginx, no Docker.

Libraries here are newer than your training data. Read the installed version's own documentation
before using routing, Prisma, Expo or NestJS features. Do not guess.

## Rules that are never broken
If a request conflicts with one of these, stop and say so.

1. **Schools never see each other.** `schoolId` comes from the login token or a saved job, never from
   the client. All school data is read and written inside `inSchool()`. Every new school table gets
   `schoolId`, foreign keys that include it, and row-level security in the same migration.
2. **Branch and ownership too.** A student reaches only their own records. An instructor reaches only
   assigned students and their own lessons. The API checks this, and a test proves the refusal.
3. **The database prevents double bookings.** The exclusion constraints are the truth. Checking first
   is only for a friendly screen. Turn a constraint error into "that time was just taken" and the next
   free times.
4. **Money is whole cents. Credit is whole minutes.** Never a decimal.
5. **Some lists only grow:** credits, refunds, issued invoices, audit log, security events, policy
   acceptances. Fix a mistake with a new row and a reason.
6. **Status changes go through `assertTransition`,** in the same transaction as the credit, money and
   audit rows they cause.
7. **Credits are added only by Stripe's signed webhook** or by the owner recording cash or a bank
   transfer. Never because the app says it paid. A repeated webhook changes nothing.
8. **Times are UTC in the database** and shown in the branch time zone. Working hours are branch clock
   times. Never use the server's or the phone's zone.
9. **A purchase and a booking keep their own copy** of the price and policy. Later changes never touch
   them.
10. **Do not store** a student's licence number, licence photo or log book hours. Record only: checked,
    when, by whom, expiry date. Never put personal details in logs, the audit log or push messages.
11. **Not an official log book.** Never call it one. Never promise bonus hours.
12. **Settings live in the database,** not in code: prices, policies, limits, state rules, wording.
    State rules have a start date.
13. **No school's name or settings in shared code.** They go in the school's row or its app settings
    file.
14. **No theory courses for sale in the app.** Apple requires in-app purchase for digital content.

## How code is arranged
- Logic lives in API services. Controllers: check input with Zod, check permission, call, return.
- The web portals and mobile app hold no business rules. They may call `packages/shared` to preview a
  result (such as a cancellation fee), and the API decides again.
- Slow or outside work (email, push, Stripe calls, website rebuild) is a pg-boss job, saved in the same
  transaction as the change that caused it. Never call outside services inside a transaction.
- Every owner, staff or admin change writes an audit row: who, what, before, after.
- In code a car is a `Resource` with type `CAR`. On screen it is a car.
- Files `kebab-case.ts`, tests `<name>.test.ts`. Money fields end in `Cents`, credit in `minutes`.

## Commands
`npm run setup` (first time, or after a new migration), `npm run dev`, `npm run dev:phone` (with the app), `npm test`, `npm run typecheck`.
In API classes always write `@Inject(Name)` in constructors: the runners produce no type information.
Every endpoint needs `@Public()`, `@LoggedIn()` or `@Allow(permission)`, and its query must use `who.scope`.

## Migrations
- Locally: `prisma migrate dev`. The server and CI: `prisma migrate deploy`. Never `migrate reset`,
  and never edit a migration that has been applied.
- Rules in `rules.sql` are not in `schema.prisma`. Read every generated migration before applying it.
- Never run anything against a live database without being asked for that exact action.

## Done means
- [ ] Matches the phase in PLAN.md, and nothing from BACKLOG.md crept in.
- [ ] Tests for the normal, edge and refused cases were RUN, and the output shown.
- [ ] Bookings, credits, money and school separation always have tests.
- [ ] Permission checked in the API; audit row written.
- [ ] Works on a small phone, with a loading, empty and error state.
- [ ] PLAN.md ticked, and DECISIONS.md updated if a choice was made.

## Working style
Ask before adding a dependency. Commit only when asked. Conventional commits (`feat:`, `fix:`).
Short answers, plain words. Say what was tested and what was not.
