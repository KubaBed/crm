# Comp AI CRM (fork trycompai/crm) - CRM Workshift

- **Slug (folder):** `crm`
- **Slug (INDEX):** `crm`
- **Type:** personal (narzędzie firmowe Workshift)
- **Status:** active (migracja z SimpleCRM, plan: `~/.claude/plans/chyba-dojrza-em-do-tego-polished-brooks.md`)
- **Repo:** https://github.com/KubaBed/crm (fork), upstream https://github.com/trycompai/crm (MIT)
- **Branch roboczy:** `workshift` (z tagu `v1.15.3`), zarazem gałąź domyślna forka;
  `release` = upstream stabilny. `CONTRIBUTING.md` opisuje przepływ upstreamu
  (`main` -> `release`) i w forku jest nieaktualny.
- **Wiki:** `wiki/projects/comp-ai-crm.md` (baza-wiedzy)
- **Created:** 2026-09-04

## Co to jest

Single-tenant CRM "agent-first": firmy, kontakty, deale, aktywności, sync Gmail/Outlook,
klucze API + REST bridge (`/rest/*`, `/openapi.json`) dla agentów (Claude Code, Hermes).
Zastępuje SimpleCRM. Vault (baza-wiedzy) zostaje źródłem wiedzy o kliencie, CRM źródłem
prawdy o pipeline'ie.

## Stack

Turborepo + Bun. `apps/app` Next.js (shadcn), `apps/api` NestJS + nestjs-trpc + Prisma,
`apps/agent` Eve (Faza 2, nieużywany na razie), Postgres 17. Deploy: Vercel (app, api) + Supabase.

## Nasze zmiany względem upstream (trzymać minimalne)

| Gdzie | Co |
|---|---|
| `apps/app/lib/deal-stage.ts` | polskie etykiety stage'ów (enum bez zmian) |
| `packages/db/src/currency.ts` | PLN dodany do listy walut (upstream: 11 walut, bez PLN) |
| `biome.jsonc`, `.oxlintrc.json` | `workshift/` wyłączone z lintów upstreamu (tabs, zakaz komentarzy) |
| `workshift/` | własne skrypty: `crm.mjs` (klient API), `sync-vault-crm.mjs` (vault -> CRM), `export/` |
| `.github/workflows/cron-mailboxes.yml` | cron syncu skrzynki i sweep otwarć ofert co 5 min (Vercel Hobby robi tylko dzienne) |
| `apps/api/src/offers/`, `record-sheet/deal-offers.tsx` | oferty z landingu (schemat `offers`, poza Prismą): sekcja "Oferta" na dealu, `GET /rest/deals/{id}/offers`, `POST /internal/offers/first-opens` (notatka przy pierwszym otwarciu); autor "z oferty" w `timeline-entry.tsx` |
| `packages/auth/src/` (`microsoft-tenant.ts`, `env.ts`, `auth.ts`, `workspace.ts`), `apps/api/src/trpc/trpc.context.ts`, `apps/app/lib/session.ts` | bezpieczeństwo (31.12.2026): Microsoft wymaga własnego `MICROSOFT_TENANT_ID` i nie jest zaufanym dostawcą przy łączeniu kont; lista `ALLOWED_SIGN_IN` sprawdzana także przy tworzeniu i odczycie sesji |

Upstream merge: `git fetch upstream --tags && git merge <tag>` po przeczytaniu CHANGELOG. Nigdy automatycznie.

## Lokalnie

```bash
cd ~/Projekty/crm
colima start                                  # Docker
docker start crm-postgres                     # kontener postgres:17-alpine (brak pluginu compose na Macu)
bun run db:deploy                             # migracje
bun x turbo run dev --filter=api --filter=app --log-order=stream   # app :3000, api :3001
bun run --filter=api dev:session              # cookie sesji bez OAuth (tylko dev)
```

`.env` w root (gitignored): `DATABASE_URL`, `BETTER_AUTH_SECRET`, `ALLOWED_SIGN_IN`, `GOOGLE_*`,
`CRM_TELEMETRY_DISABLED=1`. Sekrety nigdy w repo ani w czacie.

## Stan 2026-09-04 (sesja 1)

Zrobione lokalnie i zweryfikowane: run app+api, klucz API przez REST (`x-api-key`), `workshift/crm.mjs`,
`workshift/sync-vault-crm.mjs --apply` na lokalnej bazie (8 firm, 5 deali), polskie etykiety
(screenshot), pola własne `vault` + `zrodlo`, skill `~/.claude/skills/crm`, hook SessionEnd.
Supabase: SimpleCRM wyeksportowany do `~/Backups/simplecrm/` i spauzowany; nowy projekt
`workshift-crm` (`oapkxooqnrrymiteenkz`, eu-central-1).

## Stan 2026-09-04 (sesja 2)

Vercel: projekty `crm-app` i `crm-api`, domeny `crm2.workshift.pl` / `api.crm.workshift.pl`,
env produkcyjne (poza bazą), GitHub secrets cronu. Szczegóły i gotchas w `NOTES.md`.
Deploy: od 31.12.2026 merge do `workshift` wdraża na produkcję oba projekty, a build API stosuje migracje bazy.
Awaryjnie ręcznie: `workshift/deploy.sh <api|app> --prod` z korzenia repo.

## Next action

0. **10.10: PR #4 (`feat/crm-w-trakcie`) wdrożony na prod i scalony do `workshift` (`7bd2443`).** Deale w trakcie,
   strona Zadania, Tablica, pole `outreach`. Do zrobienia: flaga `--outreach` w `crm.mjs`, edycja terminu zadania.
1. GOTOWE: env bazy w Vercelu, deploy prod API i app, migracje, cron GitHub Actions (pierwszy run
   success), domyślna gałąź forka `workshift`, branding Workshift.
2. GOTOWE: logowanie Kuby (owner), klucze API w `~/.zshenv`, PLN, pola własne, sync vault -> prod
   (8 firm, 5 deali, `crm:` w vaulcie), import historii z SimpleCRM.
3. GOTOWE: Hermes (WSL) ma `crm` + skill + klucz; crony lead-research i weekly-review piszą/czytają
   CRM, provider domyślny z config.yaml (OpenCode Go + deepseek-v4-flash, od 08.09 po `hermes update`).
4. GOTOWE (07.09): launchd sync co 5 min; cron lead-research z CloakBrowser (`lead-sources.py`),
   GUS (`gus-lookup.py`), crawl4ai (`site-brief.py`); pola NIP/PKD w CRM.
5. **Kuba**: mail do regon_bir@stat.gov.pl o klucz produkcyjny BIR 1.1 -> `GUS_BIR_KEY` w
   `~/.hermes/.env` na WSL. Do tego czasu sandbox (dane częściowo zanonimizowane).
6. Obserwacja: 5 dni runów crona (06:30) - kryterium >= 5 kandydatów z twardym sygnałem; potem
   Faza 1f (przepięcie `crm.workshift.pl`, archiwizacja SimpleCRM) z osobnym potwierdzeniem.
6. Tydzień równolegle, potem Faza 1f (pożegnanie SimpleCRM) z osobnym potwierdzeniem kroków
   destrukcyjnych i zmianą `AUTH_COOKIE_DOMAIN` na `.crm.workshift.pl`.
