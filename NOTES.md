# NOTES - Comp AI CRM (fork)

## 2026-09-04 - start migracji z SimpleCRM

- Kontekst i decyzje: plan `~/.claude/plans/chyba-dojrza-em-do-tego-polished-brooks.md`.
  Decyzje Kuby: trycompai/crm (fork), Vercel + Supabase, agent Eve w Fazie 2, enum stage'ów
  bez zmian + polskie etykiety.
- Fork `KubaBed/crm`, klon `~/Projekty/crm`, branch `workshift` z `v1.15.3` (`3c3e07a`).
- Łatka etykiet: `apps/app/lib/deal-stage.ts` (`ccf0bdc`).
- Lokalnie: Mac nie ma pluginu `docker compose` (colima + docker CLI). Postgres odpalony
  przez `docker run --name crm-postgres ... postgres:17-alpine` z tymi samymi parametrami co
  `docker-compose.yml`. `bun run db:deploy` + `db:seed` OK.
- Supabase: odmrożenie `rldqntidhktjfeiaamkn` (SimpleCRM) do eksportu zajęło drugi slot free
  tier (limit 2 aktywne). Kolejność: eksport -> pauza SimpleCRM -> `create_project workshift-crm`.

### Wnioski z sesji 1 (ciąg dalszy)

- Fork jest PUBLICZNY. Eksport SimpleCRM z danymi klientów poszedł do `~/Backups/simplecrm/`,
  `workshift/export/` w `.gitignore`. Żadnych danych osobowych w repo.
- REST bridge = czysty REST (`/rest/companies`, `/rest/deals/{id}/stage`), spis w `/openapi.json`.
  Kontrolery Nest poza `/rest` (np. `/auth/me`). Brakujące liczby lecą jako `NaN` -> podawać jawnie.
- `/rest/api-keys` nie przyjmuje sesji z klucza API (401) - to Better Auth, nie bug.
- Klucz pola własnego = etykieta bez znaków spoza ASCII ("Źródło" -> `r_d_o`); stąd `Zrodlo`.
- Bramki: onboarding workspace (tylko owner; pierwszy zalogowany = owner) i klucz Context.dev.
  Bez agenta klucz zapisuje się bez weryfikacji (dowolne >= 8 znaków). Lokalnie dev user
  awansowany SQL-em na ownera.
- PLN nie było na liście 11 walut upstreamu -> patch `packages/db/src/currency.ts`.
- Pre-push hook: check-types + lint + lint:slop + test (testy wymagają `TEST_DATABASE_URL`
  i bazy `crm_test`). Push z `CRM_SKIP_HOOKS=1` po ręcznym `biome check` + `oxlint`.
- browser-harness wymagał kliknięcia Allow w `chrome://inspect/#remote-debugging` (Kuba kliknął).
- Sync lokalny: pierwszy `--apply` utworzył firmy, deale poległy na walucie PLN; drugi przebieg
  domknął deale (idempotencja po domenie/nazwie zadziałała).

## 2026-09-04 (sesja 2) - Faza 1b: infrastruktura prod

- Kuba dostarczył OAuth Google (plik .rtf; wartości trafiły do `.env`, plik przeniesiony do
  `~/.config/workshift-crm/`, chmod 600), dostęp do bazy Supabase i `vercel login`.
- Supabase `workshift-crm`: host bezpośredni `db.<ref>.supabase.co` nie rozwiązuje się z Dockera
  (IPv6). Działa pooler `aws-0-eu-central-1.pooler.supabase.com`: 6543 (transaction, runtime)
  i 5432 (session, migracje). `DATABASE_URL` = 6543 z `?pgbouncer=true&connection_limit=1`,
  `DIRECT_DATABASE_URL` = 5432, user `postgres.<ref>`. Connection stringi trzymamy w
  `~/.config/workshift-crm/supabase.env`; plik tworzy Kuba (klasyfikator Claude blokuje każdą
  komendę z sekretem bazy w treści), Claude tylko go `source`'uje.
- Vercel CLI 54.4.1 przez `bunx` (`npx vercel` pada na EBADDEVENGINES z Node 25). Konektor
  Vercel MCP nie ma prawa tworzyć projektów (403), więc projekty przez CLI:
  - `crm-app` (`prj_TUo86A0mrA59Uc2Mc47MjWHQc8tr`): rootDirectory `apps/app`, framework nextjs,
    domena `crm2.workshift.pl`.
  - `crm-api` (`prj_dGUaVjBwb2OXuQEYm0Nkkme3poz1`): root repo, buildCommand
    `bun apps/api/scripts/build-func.mjs` (Build Output API w `.vercel/output`), install
    `bun install`, domena `api.crm.workshift.pl`.
  - Ustawienia: `bunx vercel api /v9/projects/<name> -X PATCH -f klucz=wartość`; domeny:
    `POST /v10/projects/<name>/domains -f name=...` (workshift.pl jest na Vercel DNS, rekordy same).
  - Env production w obu projektach: API_URL, APP_URL, AUTH_COOKIE_DOMAIN, ALLOWED_SIGN_IN,
    CRM_TELEMETRY_DISABLED, BETTER_AUTH_SECRET (nowy, tylko prod), GOOGLE_CLIENT_ID/SECRET;
    api dodatkowo CRON_SECRET. Wartości generowane do `~/.config/workshift-crm/<NAZWA>` i wgrywane
    przez stdin. BRAK: DATABASE_URL, DIRECT_DATABASE_URL.
  - GitHub secrets `KubaBed/crm`: CRON_SECRET, API_URL.
- **Cookie domain na czas migracji = `.workshift.pl`**: app na `crm2.workshift.pl`, API na
  `api.crm.workshift.pl` (redirect URI OAuth zarejestrowany dla `api.crm`), wspólny rodzic to
  dopiero `workshift.pl`. Po przepięciu app na `crm.workshift.pl` zmienić na `.crm.workshift.pl`.
- Pierwszy deploy `crm-api` upadł na `bun install`: postinstall `@crm/db` czyta `DATABASE_URL`
  z `prisma.config.ts`. Bez zmiennych bazy w env nie zbuduje się ani API, ani app.
- `bunx vercel deploy --cwd apps/app` dokleja rootDirectory drugi raz ("apps/app/apps/app").
  Deploy obu projektów z korzenia repo: `workshift/deploy.sh <api|app> [--prod]` (przelinkowuje
  `.vercel/project.json` przed deployem).
- Deploy `--prod` z sesji Claude blokuje klasyfikator; produkcję odpala Kuba.

## 2026-09-04 (sesja 3) - deploy prod + branding

- Branding Workshift w forku (`1ca4530`): tokeny w `packages/ui/src/styles/globals.css` (sage/lime,
  Inter + IBM Plex Mono), `logo.tsx`, favicony, manifest, teksty "Comp AI" -> "Workshift CRM"
  poza katalogiem landing. Plik testowy upstreamu nietknięty.
- Build Output API: `build-func.mjs` wpisywał cron `*/5` do `config.json`, Vercel Hobby odrzuca
  taki deploy. Usunięty (`60cb2e9`); harmonogram prowadzi GitHub Actions z branchu domyślnego.
- Prod: `https://api.crm.workshift.pl/health` = ok/database up, migracje wykonane w buildzie,
  `https://crm2.workshift.pl` serwuje app. Domyślna gałąź forka przełączona na `workshift`
  (schedule GitHub Actions działa tylko z gałęzi domyślnej).
- "Could not reach the sign-in service" na prod: app proxuje `/api/*` do `API_URL` z `@/lib/env`
  (`NEXT_PUBLIC_API_URL`), a Turbo strict env przepuszcza do buildu tylko klucze z
  `apps/app/turbo.json` (`NEXT_PUBLIC_API_URL`, nie `API_URL`). Build wziął domyślne
  `localhost:3001` -> 502. Fix: env `NEXT_PUBLIC_API_URL=https://api.crm.workshift.pl` w `crm-app`
  + redeploy. Diagnoza: browser-harness (klik w "Continue with Google" + `Network.enable`).
- Prod skonfigurowany po zalogowaniu Kuby (owner, workspace `workshift`): PLN jako waluta
  raportowa + kursy, pola `Vault`/`Zrodlo`, `sync-vault-crm.mjs --apply` = 8 firm, 5 deali,
  linki `crm:` w vaulcie (wskazują docelowe `crm.workshift.pl`, do przepięcia działają pod `crm2`).
  Import z backupu SimpleCRM (skrypt jednorazowy w scratchpadzie): kontakty ALMA/Informax/Sawaryn,
  kwoty deali, historia jako aktywności NOTE/EMAIL/MEETING/TASK.
- `~/.zshenv`: klucze wklejone jako `nazwa API_Key: "..."` (zsh: command not found) -> przepisane
  na `CRM_API_URL`, `CRM_API_KEY`, `CRM_API_KEY_HERMES`, `CRM_API_KEY_VAULT_SYNC`. Kopia `.zshenv.bak-2026-09-04`.
- Ekran logowania: klasa `dark` na sztywno w `auth-shell.tsx` -> usunięta, polskie hasło, stopka
  linkuje do upstreamu zamiast trycomp.ai.

## 2026-09-04 (sesja 4) - Hermes podpięty do CRM

- "Host niedostępny" przez cały dzień = Tailscale zatrzymany na Macu (`tailscale up` naprawił).
  Hermes v0.21.0 na WSL (`~/.hermes/hermes-agent/venv/bin/hermes`), gateway Telegram i WebUI chodzą,
  Node w pakiecie Hermesa: `~/.hermes/node/bin/node`.
- Na hoście: `~/.hermes/scripts/crm.mjs` + wrapper `~/.hermes/scripts/crm` (source `~/.hermes/.env`),
  skill `~/.hermes/skills/crm/SKILL.md`, w `.env`: `CRM_API_URL`, `CRM_API_KEY` (klucz hermes-wsl).
  `crm whoami` z hosta OK.
- Vault na hoście: `~/baza-wiedzy` (symlink `~/.hermes/vault`), remote https bez poświadczeń, więc
  `git pull` nie działa; transport = rsync z Maca (`vault-push-hermes.sh`, launchd co godzinę).
  Hermes tworzył strony tylko lokalnie (weekly review W32/W34/W35, pipeline.md, informax reply):
  ściągnięte rsync `--ignore-existing` do vaulta na Macu i zacommitowane (`039e519`).
- Crony `workshift-lead-research` (30 6 * * *) i `workshift-weekly-review` (0 17 * * 5) padały od
  dziś na `HTTP 401 Insufficient balance` z OpenCode Go/Zen. Przełączone na `openrouter` +
  `deepseek/deepseek-v4-flash` (test curl: 200). Domyślny model Hermesa w `config.yaml` nadal
  opencode-go/minimax-m3 = chat na Telegramie też może paść, decyzja Kuby (doładować OpenCode
  albo zmienić default).
- Prompty cronów: lead-research dostał Krok 6b (każda trafiona firma -> `crm addcompany ... --zrodlo
  "Cron research"`), weekly-review podpunkt e) Pipeline CRM (`crm open`, `crm stale 7`) + 2 linie
  w digest na Telegram. Oba mają skill `crm`.
- `crm.mjs addcompany`: dedup po nazwie i domenie (pierwsza wersja zdublowała ALMĘ, usunięte).

## 2026-09-07 (sesja 5) - weryfikacja E2E, Obsidian Sync na WSL

- Cron GitHub odpala sam, ale co 1,5-4 h (dławienie schedule). Do rozważenia launchd na Macu.
- Test maila z prywatnego Gmaila NIE tworzy kontaktu: `workDomain()` zwraca null dla domen
  prywatnych, a `allowCreate = autoCreate && repliedTo` dotyczy tylko domen firmowych
  (`mailbox-match.service.ts`, `thread-writer.service.ts`). Kalendarz założył sam firmy z domen
  uczestników spotkań (smartkancelaria.pl, mate.academy, sysopspolska.pl, Dzierzbicki Kurek).
- Hermes: vault przez Obsidian Sync (`obsidian-headless`), szczegóły w wiki
  `hermes-agent-setup`. Crony wróciły na opencode-go/minimax-m3 (Kuba doładował).

## 2026-09-07 (sesja 6) - sync co 5 min z Maca, dopływ leadów, GUS

- Launchd `com.kuba.crm-mailbox-sync` (skrypt `~/.claude/hooks/crm-mailbox-sync.sh`, co 300 s,
  log `crm-mailbox-sync.log`): pierwszy run HTTP 201 synced=2. GitHub Actions zostaje jako zapas.
- Decyzje Kuby: nie ukrywamy zakładek bez backendu, UI po angielsku, bez konektorów/SSO.
- Hermes, cron `workshift-lead-research`: `--script lead-sources.py` (CloakBrowser headless przechodzi
  Cloudflare na Pracuj/JustJoin/NFJ: HTTP 200, 37 firm w 26 s; Xvfb niepotrzebny, choć zainstalowany).
  Prompt: nowy Krok 2 "źródła są już pobrane" + bramka MŚP przez `gus-lookup.py` + `site-brief.py`
  (crawl4ai) + `crm addcompany --nip --pkd`. Venv Hermesa: `playwright cloakbrowser gusregon crawl4ai`
  (przez `uv pip`, venv nie ma pip). CloakBrowser binarka: `~/.cloakbrowser/chromium-146*/chrome`.
- GUS BIR: sandbox działa (klucz testowy), produkcyjny klucz = mail Kuby do regon_bir@stat.gov.pl,
  potem `GUS_BIR_KEY` w `~/.hermes/.env`. PKD z osobnego raportu (`gus.get_pkd`).
- CRM: pola własne `NIP` (key `nip`) i `PKD` (`pkd`) na Company; `crm.mjs addcompany --nip --pkd`.
- Kopie skryptów Hermesa w repo: `workshift/hermes/` (źródło prawdy, na host przez scp).
- Skill `crm` (Mac i host): reguła o notatkach dyktowanych (Whispr Flow) -> fakty do CRM, wiedza do vaulta.
- 2026-09-07 (cd.): pierwszy run crona z ŹRÓDŁAMI (OpenRouter) przeszedł end-to-end: 9 firm spoza IT
  prześwietlonych przez site-brief + GUS, wszystkie DQ na bramce ">50 osób". Decyzja Kuby: próg
  250 (definicja MŚP UE) i "1+ oferta AI w firmie spoza IT". Crony bez własnego modelu (domyślny
  z config.yaml; Kuba sam konfiguruje provider). Prompt crona w repo: `workshift/hermes/lead-research-prompt.md`.
  `--script` musi być `.sh` (Hermes odpala `.py` systemowym Pythonem, nie venvem): `lead-sources.sh`.

## 2026-09-09 (sesja 7) - Hermes: provider OpenCode Go rozwiązany

- Błąd "HTTP 401: Model MiniMax-M2.5 is not supported" był ostatnim ogniwem łańcucha fallbacków:
  prawdziwa przyczyna to Hermes v0.21.0 bez nagłówka `x-opencode-session` (OpenCode Go odrzucał
  każde żądanie HTTP 400 "cannot be routed efficiently"), a ostatni fallback `opencode-zen/MiniMax-M2.5`
  bez środków zwracał 401. Kuba 08.09 zrobił `hermes update` do `main` (fix po v0.21.0), config
  zmigrowany do schematu `model.default` (`provider: opencode-go`, `default: deepseek-v4-flash`).
- Dowód: `hermes chat -q` odpowiada; cron lead-research 09.09 06:37 przeszedł na Go bez fallbacku
  (10 wywołań API, `base_url=https://opencode.ai/zen/go/v1`) i dodał 3 firmy
  (nazwy tylko w CRM; Zrodlo=Cron research, NIP, PKD, notatka z sygnałem i decydentem).
- Do rozważenia przez Kubę: `fallback_model` w `config.yaml` (linie 622-628) nadal kończy się na
  `opencode-zen/MiniMax-M2.5` bez środków i używa prefiksów `deepseek/...`, `moonshotai/...`, których
  flat-namespace Go nie zna. Lepszy fallback: `openrouter` + `deepseek/deepseek-v4-flash` (działał 04-07.09).
- Weekly-review (piątek 17:00) ostatnio padł 07.09 na tym samym błędzie; następny run 12.09 pójdzie
  już na Go. Nie odpalałem testowo (wysyła digest na Telegram).
- 2026-09-10 (cd. sesji 7): `fallback_model` w `~/.hermes/config.yaml` = tylko `openrouter /
  deepseek/deepseek-v4-flash` (backup `config.yaml.bak-2026-09-09`). Gateway trzeba startować
  `setsid nohup hermes gateway run &` (brak unitu systemd; `pkill -f "hermes gateway"` z SSH
  zabija też własną sesję). Weekly-review odpalony ręcznie: sukces na Go (7 wywołań, 0 fallbacków),
  draft `wiki/synthesis/weekly-review-2026-W37.md` (7 otwartych deali, 0 bez ruchu >7 dni).

## 2026-09-21 (sesja 8) - cron mailboxes: timeout, region, automatyka PR

- Mail z GitHuba "cron-mailboxes: All jobs have failed" miał dwie niezależne przyczyny, nie jedną.
- Przyczyna 1 (naprawiona w PR #1, `6693589`): `TICK_BUDGET_MS` był równy limitowi Vercela (60 s)
  i sprawdzany tylko między skrzynkami, więc tick ginął w locie i nie zapisywał kursora.
  Budżet to teraz deadline 45 s przekazany w głąb pętli wiadomości Gmaila i Outlooka.
- Deploy jest ręczny (`workshift/deploy.sh api --prod`). Integracji Git z Vercelem nie ma, więc
  sam merge do `workshift` niczego nie wdraża. Produkcja stała 16 dni za gałęzią.
- Przyczyna 2 (znaleziona 21.09, po deployu poprawki): część cold startów wiesza się na łączeniu
  z bazą. W logach runtime udany start kończy się `Database connected` i `Nest application
  successfully started`, nieudany urywa się na mapowaniu tras i ginie po 60 s. Dlatego ręczne
  wywołania (rozgrzana instancja) przechodziły, a ticki co 5 min padały.
- Region: funkcja miała w `apps/api/scripts/build-func.mjs` zaszyte `iad1`, baza stoi w
  eu-central-1. Po zmianie na `fra1` (PR #3) czas rozgrzanego ticka spadł z ~1,8 s do ~0,43 s.
- Supabase nie jest wąskim gardłem: limit 60 połączeń, w użyciu 15, aplikacja łączy się przez pooler.
- `com.kuba.crm-mailbox-sync` (launchd, co 5 min) to główny wyzwalacz i to on obrywał. Skrypt
  `~/.claude/hooks/crm-mailbox-sync.sh` ma teraz 3 próby, ponawia też przy HTTP 5xx, a do logu
  zapisuje kod wyjścia curla i status zamiast "brak sieci lub timeout".
- Automatyka PR w forku naprawiona: uprawnienie "Allow GitHub Actions to create and approve pull
  requests" włączone, `auto-pr.yml` celuje w gałąź domyślną (`github.event.repository.default_branch`),
  CI odpala się też na pushach do `workshift`. PR otwarty przez automat wymaga ręcznego zatwierdzenia
  przebiegu CI (`gh api -X POST repos/KubaBed/crm/actions/runs/<id>/approve`), bo zdarzenia od
  GITHUB_TOKEN nie wyzwalają kolejnych workflow.

## 2026-10-07 (sesja 9) - portfel sygnałów leadów, cron v4, pola Źródło/Sygnał

- Decyzja Kuby: sygnał rekrutacyjny AI przestaje być jedynym źródłem leadów. Koncepcja w vaulcie:
  `wiki/playbooks/workshift-sygnaly-leadow.md` (7 sygnałów, punktacja timing x siła, przegląd 04.11).
- CRM: pole `zrodlo` ma nowe opcje (Polecenie, Relacja, Formularz WWW, Email inbound, Telefon inbound,
  Event / społeczność, LinkedIn, Meta Lead Ads, Cron research, Nieznane). Stare id zachowane:
  Email -> Email inbound, Strona WWW -> Formularz WWW, Baza wiedzy -> Nieznane. Nowe pole firmy
  `sygnal` (label "Sygnał"; utworzone jako "Sygnal" i przemianowane, bo slug z "ł" dawał klucz `sygna`).
  Źródła 32 firm poprawione na podstawie vaulta (np. PET = Relacja, nie Polecenie).
- `crm.mjs addcompany --sygnal "<etykieta>"`, `sync-vault-crm.mjs`: nowe mapowanie źródeł, domyślnie "Nieznane".
- Cron v4 w repo (`hermes/lead-sources.py`, `hermes/lead-research-prompt.md`): S2 praca ręczna + S7 z tagiem
  seniority; poprawka parsera (linia "Opublikowana: data" brana za tytuł). NIEWDROŻONE: Tailscale na Macu
  zatrzymany, host 100.124.203.79 niedostępny. Wdrożenie: scp obu plików do `~/.hermes/scripts/` i podmiana
  promptu crona `workshift-lead-research`, potem `--debug` run skryptu.
- 2026-10-07 (cd.): WDROŻONE na host po `tailscale up`. Kopie zapasowe na hoście: prompt
  `~/.hermes/cron/prompt-006b7d9d0fb5-backup-2026-10-07.md` (v3), nowy w `prompt-006b7d9d0fb5-v4.md`;
  podmiana przez `hermes cron edit 006b7d9d0fb5 --prompt "$(cat ...)"`. Próbny run `lead-sources.sh`
  na hoście: 11 źródeł, 107 firm (S2: 50), 47 s, 24 KB (z 35 KB po wycięciu parametrów śledzących z linków).
  Poprawki po teście: limit S2 = 10 firm na zapytanie, "starszy/główny" = tag SENIOR ("ekspert" celowo bez
  tagu: w MŚP to zwykle rola "zanim zatrudnicie"). Pierwszy run agenta v4: 2026-10-08 06:30.

## 2026-10-09/10 (sesja 10) - deale w trakcie, strona Zadania, poprawki wyświetlania (PR #4, scalony `7bd2443`)

- Zgłoszenie Kuby: trudno znaleźć deale faktycznie w toku, zadania nieklikalne, część rzeczy źle się wyświetla.
  Diagnoza na prod: 21 otwartych zadań, a pulpit pokazywał tylko 2 zaległe; endpoint `my-tasks` nieużywany
  w UI; 7 deali outreachowych z 05.10 w etapie Kontakt mieszało się z rozmowami; kwoty ucinane
  ("101,9 tys. z"); format liczb przeskakiwał między serwerem (en-US) a przeglądarką (pl-PL).
- Zmiany (gałąź `feat/crm-w-trakcie`, PR #4, wdrożone na prod 10.10): strona `/tasks` z grupami terminów
  (czas warszawski, `apps/app/lib/tasks.ts`), klik w zadanie otwiera rekord na Activity z filtrem
  "Do zrobienia" (`useOpenRecord(ref, { tab, timeline })`), odhaczenie z "Cofnij"; deale: widoki
  `active` / `outreach` / `open` / `closed` (`apps/api/src/deals/deal-views.ts`), domyślnie `active`,
  sort `progress` (etap malejąco, potem ostatnia aktywność), kolumna "Następny krok" (`nextTask` w liście),
  układ Tablica z przeciąganiem (`packages/ui/src/components/kanban.tsx`); firmy: widoki
  `active` / `outreach` / `idle` (`apps/api/src/companies/company-views.ts`), domyślnie `active`;
  stała locale `LOCALE = "pl-PL"` i `TIME_ZONE` w `packages/ui/src/lib/format.ts`; polskie etykiety
  na pulpicie, w dealach, firmach, zadaniach, menu i osi aktywności.
- **Outreach = pole deala CHECKBOX z kluczem `outreach`** (prod: `cmv1iazv6000006jn42azim2k`).
  Zaznaczone na 7 dealach (Interlogis, HORIZON, FreshQ, Reto MB, Fastline, Nacomi, Ferma Materna).
  Nowy deal outreachowy trzeba oznaczyć (`PATCH /rest/deals/{id}` z `{"data":{"fields":{"outreach":true}}}`),
  inaczej trafi do "W trakcie". `crm.mjs` i Hermes jeszcze tego nie robią.
- Testy integracyjne wymagają bazy `crm_test`. Bez niej pada 54 testów API i 16 telemetrii (wygląda jak
  regresja, a nie jest). Założenie: `cd packages/db && bun --env-file=../../.env run db:test`.
- Podgląd lokalny w Claude Code: konfiguracja `crm` w `~/Projekty/workshift-landing/.claude/launch.json`
  z `unset PORT` (harness podaje `PORT=3000` obu aplikacjom i API zajmowało port aplikacji).
- Prod po deployu: API `/health` ok, `deals/search status=active` = 11, `outreach` = 7; strony pulpitu,
  zadań, listy i tablicy sprawdzone w Brave.

## 2026-10-15 (sesja 11) - schemat public zamknięty przed Data API Supabase

- Znalezisko z sesji ofert (workshift-landing): advisor `rls_disabled_in_public` (ERROR) na 61 tabelach.
  Stan faktyczny był gorszy niż SELECT: domyślne granty Supabase dawały `anon` i `authenticated` pełne
  CRUD + TRUNCATE, a `curl /rest/v1/deal` i `/rest/v1/apikey` z kluczem anon zwracały 200 z danymi.
- Rekonesans: nic w CRM nie używa Data API ani kluczy Supabase (brak SDK, w Vercelu crm-app/crm-api
  zero zmiennych SUPABASE, zero ruchu w edge_logs w 24 h). Klucze anon/publishable nie występują w
  żadnym pliku ani w historii gita; ref projektu jest w historii publicznego forka (PROJECT.md).
  Decyzja Kuby: bez rotacji kluczy.
- Migracja `20261015120000_lock_public_from_data_api`: revoke dla anon/authenticated (tabele, sekwencje,
  funkcje), `ALTER DEFAULT PRIVILEGES FOR ROLE postgres` na przyszłe tabele, ENABLE RLS bez polityk na
  każdej tabeli public. Blok w `DO` pomija revoke, gdy ról Supabase nie ma (lokalny docker, crm_test).
  `service_role` i schemat `offers` nietknięte. Próba na sucho w transakcji wycofanej wyjątkiem, potem
  ręcznie `prisma migrate deploy` przez pooler 5432 (`DATABASE_URL=$DIRECT_DATABASE_URL` z
  `~/.config/workshift-crm/supabase.env`, uruchomione z `packages/db`).
- Po wdrożeniu: anon (legacy i `sb_publishable_`) dostaje 42501 na odczyt i zapis, advisor bez
  `rls_disabled_in_public` (zostaje INFO `rls_enabled_no_policy`, zamierzone), API `/health` ok,
  `crm.mjs whoami` i `open` działają, w logach Postgresa brak innych błędów uprawnień.
- Pułapka na przyszłość: nowe tabele z migracji Prisma nie dostaną grantów dla API (default privileges),
  ale RLS trzeba im włączać w migracji, inaczej advisor znów pokaże ERROR. Default privileges roli
  `supabase_admin` w public nadal dają anon granty (postgres nie może ich zmienić); dotyczy tylko
  obiektów tworzonych przez Supabase, nie przez Prismę.

## 2026-10-15 (sesja 12) - oferty z landingu widoczne przy dealu

- Landing (KubaBed/workshift-landing#25) trzyma oferty w schemacie `offers` tej samej bazy (`offers.offer`
  z `deal_id` -> `public.deal.id`, log `offers.offer_event`). Schemat należy do `postgres`, więc CRM czyta go
  `$queryRaw` bez grantów; Prisma go nie zna (zero dryfu migracji), definicja żyje w repo landingu.
- Moduł `apps/api/src/offers/`: `offers.forDeal` (tRPC + `GET /rest/deals/{id}/offers`): oferty deala z licznikami
  (otwarcia = `view`, wejścia = `unlock_*`, pobrania PDF, liczba różnych `ip_hash`, pierwsze/ostatnie otwarcie)
  i 20 ostatnich zdarzeń. Nie wychodzą `ip_hash`, `user_agent`, `pdf_path`, `content`, hashe haseł/tokenów.
  Brak schematu (lokalny docker, `crm_test`) = pusta lista.
- Sweep `POST /internal/offers/first-opens` (CRON_SECRET, krok w `cron-mailboxes.yml`): pierwsze `view`/`unlock_*`
  oferty podpiętej do niearchiwalnego deala -> `activity NOTE` "Klient otworzył ofertę", autor = owner deala,
  `meta {source: "offer", event: "first_open", offerId, slug, eventId, kind}`, dedup po `meta.offerId`,
  advisory lock. Oś czasu pokazuje autora "z oferty".
- Pułapka: liczą się też wejścia samego Kuby (np. podgląd przed wysłaniem). Podpinaj `deal_id` dopiero po
  wysłaniu linku albo licz się z tym, że "pierwsze otwarcie" będzie Twoje.
- `crm.mjs offers <dealId>`. Test: `apps/api/test/deal-offers.integration.spec.ts` (tworzy minimalny schemat
  `offers` w `crm_test` i go usuwa).

- Prod 15.10: PR #6 scalony (`6e3be64`), API i app wdrożone. Test na `test-supabase` podpiętej do deala testowego:
  sekcja i notatka "Klient otworzył ofertę" (autor "z oferty") widoczne w UI, drugi sweep nic nie dubluje; oferta
  odpięta, deal i firma "TEST oferty CRM" zarchiwizowane. Sweep na prod wołany kodem serwisu przeciw bazie
  (`CRON_SECRET` w Vercelu jest szyfrowany, nie da się go pobrać).
- **Zamknięte 19.10 (sesja 14): cron GitHub Actions.** `cron-mailboxes` w praktyce odpala się kilka razy na dobę (14.10: 06:45,
  12:27, 17:28, 20:54 UTC), a `gh workflow run` zwraca 422 "Actions has been disabled for this repository", mimo że
  `actions/permissions` pokazuje `enabled: true`. Dopóki to trwa, notatka o pierwszym otwarciu (i sync skrzynek)
  przychodzi z opóźnieniem godzin, nie minut.

## 2026-10-15 (sesja 13) - harmonogram /internal/* przeniesiony do pg_cron

- Przyczyna 422 przy `gh workflow run`: GitHub sam wyłączył workflowy w forku. Baner na stronie Actions:
  "Workflows are not currently being run on this fork due to the scale of GitHub Actions usage. A repository
  maintainer can choose to re-enable these." `actions/permissions` dalej pokazuje `enabled: true`, więc API tego
  nie zdradza. Ostatni przebieg schedule 14.10 20:54 UTC; wcześniej i tak co 1,5-6 h.
- Sync skrzynek chodził co 5 min z launchd na Macu (`com.kuba.crm-mailbox-sync`), sweep ofert nie miał żadnego
  działającego wyzwalacza.
- Wybór Kuby (menu A/B/C/D): pg_cron + pg_net w Supabase `workshift-crm`. Joby `crm-sync-mailboxes` (`*/5`),
  `crm-offers-first-opens` (`2-59/5`), `crm-cron-history-cleanup` (dziennie 03:17). CRON_SECRET w Vault
  (`crm_cron_secret`), wgrany z pliku lokalnego przez `bunx prisma db execute --stdin` (md5 zgodne z plikiem).
  Zapis stanu i komendy kontrolne: `workshift/supabase/pg-cron.sql`. Nie jest to migracja Prismy.
- Weryfikacja 15.10: ticki 07:15 i 07:20 (sync, HTTP 201 `synced:1`) i 07:17 (oferty, HTTP 201 `logged:0`).
  Po niej launchd `com.kuba.crm-mailbox-sync` wyładowany (`launchctl unload`, plist zostaje), żeby sync nie szedł
  podwójnie. Powrót: `launchctl load ~/Library/LaunchAgents/com.kuba.crm-mailbox-sync.plist`.

## 2026-10-19 (sesja 14) - Actions w forku włączone

- Od 14.10 21:00 UTC nie poszedł żaden przebieg Actions: ani crony, ani CI i Auto PR dla PR-ów #5-#7 (otwarte
  ręcznie). `cron-daily` (`/internal/sync/rates`, `/internal/archive/prune`) nie miał zastępstwa w pg_cron.
- Najpierw `cron-mailboxes` wyłączony przez API (`PUT .../workflows/cron-mailboxes.yml/disable`, stan
  `disabled_manually`), bo te same endpointy woła pg_cron. Potem Actions włączone przyciskiem "I understand my
  workflows, go ahead and re-enable them" na github.com/KubaBed/crm/actions. Blokady forka nie da się zdjąć przez API.
- Aktywne: Auto PR, CI, PR base, PR title, Release, `cron-daily` (05:17 UTC).
- Uwagi z HANDOFF.md z 20.09 o Auto PR (uprawnienie do tworzenia PR, cel `main`) są nieaktualne: naprawione 21.09
  w PR #2, `can_approve_pull_request_reviews: true`.

## 2026-10-20 - cron-daily przeniesiony do pg_cron

- Nocny przegląd infry: `cron-daily` bez przebiegu od 14.10 10:13 UTC. Przyczyna: blokada forka 14-19.10
  (wszystkie workflowy), a w dniu włączenia 05:17 już minęło. GitHub startował ten cron z opóźnieniem 4-8 h
  (09:30-13:10 UTC). Kursy w `exchangeRate` stały na 14.10.
- Innego wyzwalacza nie było: projekt Vercel `crm-api` ma `crons.definitions = []`, więc `apps/api/vercel.json`
  nic nie odpala.
- Wybór Kuby (B + A): ręczny `gh workflow run` (kursy z 20.10, HTTP 201), joby pg_cron `crm-sync-rates`
  (05:17) i `crm-archive-prune` (05:22), test `net.http_post` z bazy = 201 dla obu. `cron-daily` wyłączony
  przez API (`disabled_manually`).

## 2026-11-23 - better-auth 1.7.7 (gałąź `chore/better-auth-1.7`, niezacommitowane)

- Worktree `~/Projekty/crm-better-auth-1.7`. Pełny merge `upstream/main` odłożony: 34 konflikty, bo better-auth 1.7.7
  siedzi w commicie `ee56599` razem z redesignem Neo (314 plików). Przeniesiona tylko część auth z tego commita.
- Zmiany: better-auth, sso, api-key i core 1.6.35 -> 1.7.7, nestjs-better-auth 2.8.0, override multer 2.5.0;
  Slack przez `linkSocial` i ścieżki `/link-social`, `/callback`, nowy `slack-oauth-callback.ts` przekierowuje
  stary adres `/oauth2/callback/slack`; `getAccessToken` po `accountId`.
- Sprawdzone lokalnie: check-types 13/13, lint, lint:slop, build api i app. Testy z bazą `crm_test` (colima +
  `crm-postgres`, `bun --env-file=.env run --filter=@crm/db db:test`): auth 44/44 razem ze strażnikiem Slacka,
  api 393, app 175, db 115. Jedyny czerwony to `agent: retireExhausted`, pada tak samo na `workshift`.
- Na działającej instancji lokalnej: `sign-in/social` i `link-social` dla Google zwracają adres accounts.google.com,
  sesja dev działa, strażnik Slacka daje 401 bez sesji i 403 dla osoby spoza workspace, stare `/sign-in/oauth2` = 404.
  Lokalny `.env` nie ma zmiennych Slacka, więc pełne łączenie Slacka i prawdziwe logowanie Google zostają na preview.
- `docs/connections.md` poprawiony na nowe ścieżki (tekst z upstreamu).
- Audyt 147 -> 137. Pozostałe alerty better-auth dotyczą kopii 1.4.22 w `@better-auth/cli` (dev).

## 2026-12-07 - sync wraca po ponownym logowaniu, CI na bunie 1.4.3

- PR #12 (`2e9e78d`): `onConnected` w serwisach Google i Microsoft wraca źródło z `NEEDS_RECONNECT` do `IDLE`, gdy zakres
  jest przyznany, konto ma refresh token i `account.updatedAt` jest nowsze niż `updatedAt` wiersza `mailboxSync`.
  Upstream (`ee56599`) tego nie ma, to nasza różnica. Test: `apps/api/test/mailbox-reconnect.spec.ts`.
  Wdrożone na prod 7.12 10:58 UTC (`crm-3v8o3xgex`); rollback w Vercelu do `crm-qnrlj8hc4`. Migracji nie było.
- Znane ograniczenie: odświeżenie access tokenu też zmienia `account.updatedAt`, więc źródło zatrzymane przez 401 z API
  (nie przez token) ponawia się ok. raz na godzinę.
- PR #13 (`6b64e1b`): `packageManager` i `devEngines` na bun 1.4.3. Od PR #11 `bun.lock` ma `lockfileVersion: 3`,
  którego bun 1.3.12 nie czyta, więc CI padało na `bun install --frozen-lockfile`.
- `agent: retireExhausted` padał lokalnie przez stare wiersze w `crm_test`. Po `db:test --reset` przechodzi (367/367).
- Sygnał: nocny przegląd infry pyta `mailboxSync` o wiersze z `lastSyncedAt` starszym niż 24 h i zgłasza P1
  (`~/.claude/headless-jobs/infra-przeglad/prompt.md`, sekcja B punkt 4).


## 2026-12-19 - hook Stop i REVIEW.md

- `workshift/check.sh`: check-types, lint, lint:slop i testy (bez lokalnego Postgresa tylko app, db, env, validation; resztę robi CI).
- `workshift/stop-check.py`: hook Stop podpinany w `~/.claude/settings.json`, bo sesje CRM startują w `~/Projekty`, a nie tutaj.
  Działa tylko, gdy sesja edytowała kod CRM. Trzy próby, potem przepuszcza z ostrzeżeniem. Wyłącznik: `touch ~/.claude/state/crm-check-off`.
- `REVIEW.md`: definicja porażki i limit 5 nitów. `/code-review` czyta go z `origin/workshift`, więc działa dopiero po pushu.

## 2026-12-31 - Vercel połączony z GitHubem

- `crm-app` i `crm-api` są podpięte do `KubaBed/crm`, gałąź produkcyjna `workshift`. Merge wdraża oba projekty.
- Build API w produkcji odpala `prisma migrate deploy` (`apps/api/scripts/build-func.mjs`), więc merge z migracją od razu zmienia bazę.
  Oba projekty budują się równolegle, bez ustalonej kolejności, dlatego migracja musi działać też ze starszą wersją aplikacji.
- Podglądy PR są wyłączone przez Ignored Build Step w wariancie „Only build production”:
  `if [ "$VERCEL_ENV" == "production" ]; then exit 1; else exit 0; fi`. Zmienne są tylko dla produkcji, a logowanie Google
  nie zna adresów podglądów.
- Pułapka: skrócona wersja `[ "$VERCEL_ENV" != "production" ]` lokalnie zwraca dobre kody, ale Vercel anulował przy niej także
  produkcję (merge PR #19), a status na GitHubie był zielony. Po zmianie reguły sprawdź, czy wdrożenie ma stan READY.
- Pułapka: przy podpinaniu przez API Vercel ustawił gałąź produkcyjną `main` mimo domyślnej `workshift` w repo.
  Poprawka: `PATCH /v9/projects/<projekt>/branch` z `branch=workshift`.
- Cofnięcie wdrożenia: Instant Rollback w Vercelu. Nie cofa migracji bazy.

## 2026-12-31 - poprawki po przeglądzie bezpieczeństwa z 23.12

- Microsoft: `MICROSOFT_TENANT_ID` jest wymagany, gdy logowanie Microsoft jest skonfigurowane, a wartości `common`,
  `organizations` i `consumers` zatrzymują start. Microsoft zniknął z `trustedProviders`. Na produkcji Microsoft
  pozostaje wyłączony, więc nic się nie zmienia w działaniu.
- Lista `ALLOWED_SIGN_IN`: adres spoza listy nie dostaje nowej sesji, a istniejąca sesja i klucz API przestają działać
  w tRPC, moście REST i aplikacji. Kontrolery ze strażnikiem biblioteki (`/auth/me`, załączniki rozmów, obrazy
  publikacji) dostają tę samą kontrolę w jednym miejscu: `withSignInAllowList` w `apps/api/src/auth/allow-listed-auth.ts`,
  podpięte w `app.module.ts`. Poza zasięgiem zostają endpointy samego better-auth pod `/api/auth/*`: przy zmianie listy
  trzeba usunąć sesje i klucze API osób, które z niej wypadły.
- Logi: token w adresie `/api/publications/files/<token>/<kind>` jest zastępowany przez `[redacted]` w logu żądań
  i w logu wyjątków (`apps/api/src/logging/loggable-path.ts`). Nowa trasa z sekretem w ścieżce wymaga dopisania tam wzorca.
- Z repo wyszły nazwy firm z notatki z 09.09 i skompilowany plik Pythona. Notatki z nazwami klientów i leadów idą
  do vaulta, nie tutaj (repo jest publiczne).
