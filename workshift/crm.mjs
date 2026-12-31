#!/usr/bin/env node
/**
 * crm.mjs - cienki klient CRM (Comp AI CRM, fork KubaBed/crm) dla agentów.
 *
 * Używany przez Claude Code (skill `crm`), Hermesa (WSL) i hooki sesyjne.
 * Zero zależności: Node >= 18 (fetch). Transport: REST bridge `/rest/*` z nagłówkiem
 * `x-api-key` (Better Auth apiKey plugin; klucz = pełna sesja Kuby, single tenant).
 *
 * Konfiguracja (env):
 *   CRM_API_URL   np. https://api.crm.workshift.pl  (lokalnie http://localhost:3001)
 *   CRM_API_KEY   klucz z Settings -> API keys (nigdy w repo, nigdy w czacie)
 *
 * Komendy:
 *   crm.mjs open [--json]                   otwarte deale, najstarsza aktywność na górze
 *   crm.mjs find "<fraza>" [--json]         firmy + kontakty + deale
 *   crm.mjs company <id> | contact <id> | deal <id>      pełny rekord + ostatnie aktywności
 *   crm.mjs note <deal|company|contact> <id> "<tekst>" [--subject "..."]
 *   crm.mjs stage <dealId> <STAGE> [--reason "..."]     STAGE = DEMO_BOOKED|QUALIFIED_TO_BUY|
 *                                                       DECISION_MAKER_BOUGHT_IN|CONTRACT_SENT|
 *                                                       CLOSED_WON|CLOSED_LOST|UNQUALIFIED_TO_BUY
 *   crm.mjs stale [dni=7] [--json]          otwarte deale bez aktywności >= N dni
 *   crm.mjs offers <dealId> [--json]        oferty deala (schemat offers): status, ważność, otwarcia, PDF, zdarzenia
 *   crm.mjs addcompany "<nazwa>" [domena] [--industry "..."] [--zrodlo "Cron research"] [--sygnal "Rekrutacja AI"] [--note "..."] [--nip ..] [--pkd ..]
 *                                           firma bez deala; dedup po domenie/nazwie; źródło i sygnał = opcje pól Zrodlo i Sygnał
 *   crm.mjs planer [stan]                   publikacje: co czeka, otwarte uwagi Kuby, najbliższe terminy
 *   crm.mjs planer temat <topicId>          treść, uwagi i historia jednego tematu
 *   crm.mjs planer tekst <id> <plik.txt>    nowy tekst posta z pliku (cofa akceptację)
 *   crm.mjs planer plik <id...> <plik>      grafika (zamieniana na JPG) albo wideo MP4 do 3 MB (cofa akceptację)
 *   crm.mjs planer uwaga <id> "<tekst>"     komentarz jako Claude
 *   crm.mjs planer zalatwione <commentId>   zamyka uwagę
 *   crm.mjs planer oddaj <id...>            szkic do akceptacji Kuby
 *                                           (akceptacji z klucza API nie ma, robi ją tylko Kuba w CRM)
 *   crm.mjs raw <METHOD> </rest/path> ['<json body>']   ucieczka: dowolny endpoint z /openapi.json
 *   crm.mjs whoami                          sprawdza klucz (1 zapytanie o firmy)
 *
 * Wszystkie komendy z `--json` drukują surową odpowiedź (dla agentów); bez flagi
 * drukują skrót czytelny dla człowieka. Kod wyjścia != 0 przy błędzie HTTP.
 */

const API_URL = (process.env.CRM_API_URL || 'http://localhost:3001').replace(/\/+$/, '')
const API_KEY = process.env.CRM_API_KEY

const STAGE_LABEL = {
  DEMO_BOOKED: 'Kontakt',
  QUALIFIED_TO_BUY: 'Konsultacja',
  DECISION_MAKER_BOUGHT_IN: 'Decydent na tak',
  CONTRACT_SENT: 'Oferta',
  CLOSED_WON: 'Wygrana',
  CLOSED_LOST: 'Przegrana',
  UNQUALIFIED_TO_BUY: 'Zaparkowany',
}
const OPEN_STAGES = ['DEMO_BOOKED', 'QUALIFIED_TO_BUY', 'DECISION_MAKER_BOUGHT_IN', 'CONTRACT_SENT']

function die(msg, code = 1) {
  console.error(`crm.mjs: ${msg}`)
  process.exit(code)
}

export async function api(method, path, body) {
  if (!API_KEY) die('brak CRM_API_KEY w env')
  // Ścieżka zaczynająca się od '!' omija prefiks /rest (kontrolery Nest, np. !/auth/me).
  const url = path.startsWith('!') ? `${API_URL}${path.slice(1)}` : `${API_URL}/rest${path.startsWith('/') ? path : '/' + path}`
  const res = await fetch(url, {
    method,
    headers: { 'x-api-key': API_KEY, 'content-type': 'application/json', accept: 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  let data = text
  try { data = text ? JSON.parse(text) : null } catch { /* nie-JSON, zostaje tekst */ }
  if (!res.ok) {
    const msg = data && typeof data === 'object' ? (data.message || JSON.stringify(data)) : text
    throw new Error(`${method} ${path} -> HTTP ${res.status}: ${msg}`)
  }
  return data
}

import { pathToFileURL } from 'node:url'
const IS_CLI = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
const args = IS_CLI ? process.argv.slice(2) : []
const json = args.includes('--json')
const flag = (name) => {
  const i = args.indexOf(name)
  return i === -1 ? undefined : args[i + 1]
}
const positional = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--') && args[i - 1] !== '--json'))

const fmtDate = (iso) => (iso ? String(iso).slice(0, 10) : '-')
const daysSince = (iso) => (iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 86400000) : null)
const fmtStamp = (iso) => (iso ? new Date(iso).toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw', dateStyle: 'short', timeStyle: 'short' }) : '-')
const OFFER_URL = 'https://www.workshift.pl/oferta'
const OFFER_EVENT_LABEL = { unlock_password: 'wejście hasłem', unlock_token: 'wejście z linku', view: 'otwarcie', pdf: 'pobranie PDF' }
const money = (d) => (d.amountCents != null ? `${(d.amountCents / 100).toLocaleString('pl-PL')} ${d.currency}` : '-')

function printDeals(rows) {
  if (!rows.length) return console.log('(brak)')
  for (const d of rows) {
    const age = daysSince(d.lastActivityAt ?? d.createdAt)
    const stale = age != null && age >= 7 && OPEN_STAGES.includes(d.stage) ? ` [${age}d bez ruchu]` : ''
    console.log(`${d.id}  ${STAGE_LABEL[d.stage] || d.stage}  ${d.company?.name || '?'}  "${d.name}"  ${money(d)}  ost. aktywność ${fmtDate(d.lastActivityAt)}${stale}`)
  }
}

async function allOpenDeals() {
  const out = []
  for (let page = 1; page < 50; page++) {
    const r = await api('POST', '/deals/search', { page, pageSize: 100, stage: OPEN_STAGES, sort: 'lastActivityAt', dir: 'asc' })
    out.push(...(r.rows || []))
    if (out.length >= (r.total || 0) || !(r.rows || []).length) break
  }
  return out.sort((a, b) => new Date(a.lastActivityAt ?? a.createdAt) - new Date(b.lastActivityAt ?? b.createdAt))
}

const commands = {
  async whoami() {
    // Uwaga: /api-keys odrzuca sesje z klucza API (401) - to zachowanie Better Auth, nie błąd.
    const r = await api('POST', '/companies/search', { page: 1, pageSize: 1 })
    console.log(json ? JSON.stringify(r, null, 2) : `OK: ${API_URL}, klucz ważny, firm w CRM: ${r.total}`)
  },

  async open() {
    const rows = await allOpenDeals()
    json ? console.log(JSON.stringify(rows, null, 2)) : printDeals(rows)
  },

  async stale() {
    const days = Number(positional[1] || 7)
    const rows = (await allOpenDeals()).filter((d) => (daysSince(d.lastActivityAt ?? d.createdAt) ?? 0) >= days)
    json ? console.log(JSON.stringify(rows, null, 2)) : printDeals(rows)
  },

  async find() {
    const q = positional[1]
    if (!q) die('użycie: find "<fraza>"')
    const [c, k, d] = await Promise.all([
      api('POST', '/companies/search', { q, page: 1, pageSize: 10 }),
      api('POST', '/contacts/search', { q, page: 1, pageSize: 10 }),
      api('POST', '/deals/search', { q, page: 1, pageSize: 10 }),
    ])
    if (json) return console.log(JSON.stringify({ companies: c.rows, contacts: k.rows, deals: d.rows }, null, 2))
    console.log(`Firmy (${c.total}):`); for (const x of c.rows || []) console.log(`  ${x.id}  ${x.name}  ${x.domain || ''}`)
    console.log(`Kontakty (${k.total}):`); for (const x of k.rows || []) console.log(`  ${x.id}  ${x.firstName} ${x.lastName || ''}  ${x.email || ''}  ${x.company?.name || ''}`)
    console.log(`Deale (${d.total}):`); printDeals(d.rows || [])
  },

  async company() { await show('companies', 'companyId') },
  async contact() { await show('contacts', 'contactId') },
  async deal() { await show('deals', 'dealId') },

  async note() {
    const [, kind, id, ...rest] = positional
    const text = rest.join(' ')
    const key = { deal: 'dealId', company: 'companyId', contact: 'contactId' }[kind]
    if (!key || !id || !text) die('użycie: note <deal|company|contact> <id> "<tekst>"')
    const r = await api('POST', '/activities', { type: 'NOTE', subject: flag('--subject') || undefined, body: text, [key]: id })
    console.log(json ? JSON.stringify(r, null, 2) : `notatka zapisana: ${r.id}`)
  },

  async stage() {
    const [, id, stage] = positional
    if (!id || !STAGE_LABEL[stage]) die(`użycie: stage <dealId> <${Object.keys(STAGE_LABEL).join('|')}>`)
    const r = await api('PATCH', `/deals/${id}/stage`, { stage, closedReason: flag('--reason') || undefined })
    console.log(json ? JSON.stringify(r, null, 2) : `deal ${id} -> ${STAGE_LABEL[stage]}`)
  },

  async addcompany() {
    const [, name, domainArg] = positional
    if (!name) die('użycie: addcompany "<nazwa>" [domena] [--industry ..] [--zrodlo ..] [--sygnal ..] [--note ..]')
    const domain = domainArg ? domainArg.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0] : undefined
    const byName = await api('POST', '/companies/search', { q: name, page: 1, pageSize: 10 })
    const byDomain = domain ? await api('POST', '/companies/search', { q: domain, page: 1, pageSize: 10 }) : { rows: [] }
    const dup = [...(byName.rows || []), ...(byDomain.rows || [])].find((c) => (domain && c.domain === domain) || c.name.toLowerCase() === name.toLowerCase())
    if (dup) return console.log(json ? JSON.stringify({ existing: dup }, null, 2) : `istnieje: ${dup.id}  ${dup.name}  ${dup.domain || ''}`)
    const me = await api('GET', '!/auth/me')
    const ownerId = me?.user?.id || me?.id
    const company = await api('POST', '/companies', { name, domain, ownerId })
    const fields = {}
    const zrodloLabel = flag('--zrodlo') || 'Cron research'
    const defs = await api('GET', '/fields?entity=COMPANY').catch(() => [])
    const defList = Array.isArray(defs) ? defs : defs.rows || []
    const optionId = (key, label) => defList.find((f) => f.key === key)?.options?.find((o) => o.label === label)?.id
    const zrodloId = optionId('zrodlo', zrodloLabel)
    if (zrodloId) fields.zrodlo = zrodloId
    const sygnalLabel = flag('--sygnal')
    if (sygnalLabel) {
      const sygnalId = optionId('sygnal', sygnalLabel)
      if (sygnalId) fields.sygnal = sygnalId
      else console.error(`uwaga: brak opcji Sygnał "${sygnalLabel}", pole pominięte`)
    }
    if (flag('--nip')) fields.nip = flag('--nip')
    if (flag('--pkd')) fields.pkd = flag('--pkd')
    const data = { fields }
    if (flag('--industry')) data.industry = flag('--industry')
    if (domain) data.website = `https://${domain}`
    await api('PATCH', `/companies/${company.id}`, { data })
    if (flag('--note')) await api('POST', '/activities', { type: 'NOTE', subject: 'Research', body: flag('--note'), companyId: company.id })
    console.log(json ? JSON.stringify(company, null, 2) : `utworzono: ${company.id}  ${name}  ${domain || ''}  źródło: ${zrodloLabel}${sygnalLabel ? `  sygnał: ${sygnalLabel}` : ''}`)
  },

  async offers() {
    const id = positional[1]
    if (!id) die('użycie: offers <dealId>')
    const r = await api('GET', `/deals/${encodeURIComponent(id)}/offers`)
    if (json) return console.log(JSON.stringify(r, null, 2))
    if (!r.offers.length) return console.log('(brak ofert przy tym dealu)')
    const status = (o) => (o.status === 'active' ? (o.expired ? 'wygasła' : 'aktywna') : o.status === 'draft' ? 'szkic' : 'wycofana')
    for (const o of r.offers) {
      console.log(`${OFFER_URL}/${o.slug}  ${status(o)}${o.isTest ? ' [test]' : ''}  ważna do ${fmtDate(o.expiresAt)}`)
      console.log(`  otwarcia ${o.views} (adresów ${o.visitors}), wejścia ${o.unlocks}, PDF ${o.hasPdf ? o.pdfDownloads : 'brak'}, pierwsze ${fmtStamp(o.firstOpenedAt)}, ostatnie ${fmtStamp(o.lastOpenedAt)}`)
    }
    console.log('--- ostatnie zdarzenia:')
    for (const e of r.events) console.log(`  ${fmtStamp(e.occurredAt)}  ${OFFER_EVENT_LABEL[e.kind] || e.kind}  ${e.slug}  ${e.country || ''}`)
  },

  async planer() {
    const [, action = 'stan', id, value] = positional
    const run = planner[action]
    if (!run) die(`użycie: planer <${Object.keys(planner).join('|')}>`)
    if (action !== 'stan' && !id) die(`użycie: planer ${action} <id>`)
    await run(id, value)
  },

  async raw() {
    const [, method, path, body] = positional
    if (!method || !path) die('użycie: raw <METHOD> </path> [\'<json>\']')
    const r = await api(method.toUpperCase(), path, body ? JSON.parse(body) : undefined)
    console.log(JSON.stringify(r, null, 2))
  },
}

const PUBLICATION_STATUS = { IDEA: 'pomysł', DRAFT: 'szkic', REVIEW: 'czeka na Kubę', APPROVED: 'zaakceptowane', SCHEDULED: 'zaplanowane', PUBLISHED: 'opublikowane', EXPIRED: 'przeterminowane' }
const publicationState = (p) => {
  const delivery = p.status === 'APPROVED' ? p.delivery : null
  if (delivery?.state === 'failed') return `NIE WYSZŁO: ${delivery.error}`
  if (delivery?.state === 'sending') return 'publikuje się'
  if (delivery?.state === 'waiting' && p.day) return 'zaplanowane, wyjdzie samo'
  return PUBLICATION_STATUS[p.status]
}
const publicationWhen = (p) => (p.day ? `${p.day}${p.time ? ` ${p.time}` : ''}` : 'bez terminu')
const publicationLine = (p) => `  ${p.id}  ${publicationWhen(p)}  ${p.channel}  ${publicationState(p)}${p.openComments ? `  [otwarte uwagi: ${p.openComments}]` : ''}`

const planner = {
  async stan() {
    const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10)
    const board = await api('GET', `/publications/board?from=${day(-1)}&to=${day(180)}`)
    if (json) return console.log(JSON.stringify(board, null, 2))
    const items = [...new Map([...board.planned, ...board.queue].map((p) => [p.id, p])).values()].filter((p) => p.status !== 'EXPIRED')
    const topics = Map.groupBy(items, (p) => p.topicId)
    for (const [topicId, group] of topics) {
      console.log(`${group[0].title}  (temat ${topicId})`)
      for (const p of group) console.log(publicationLine(p))
    }
    if (!items.length) console.log('(brak)')
  },

  async temat(id) {
    const topic = await api('GET', `/publications/topics/${id}`)
    if (json) return console.log(JSON.stringify(topic, null, 2))
    console.log(topic.title)
    for (const p of topic.publications) {
      console.log(`\n${publicationLine(p)}${p.link ? `\n  link: ${p.link}` : ''}\n${p.text || '(brak tekstu)'}`)
      for (const c of p.comments) console.log(`  - ${c.resolved ? '[załatwione] ' : ''}${c.authorName}, ${fmtStamp(c.createdAt)} (${c.id})${c.quote ? `: „${c.quote}”` : ''}: ${c.body}`)
    }
  },

  async tekst(id, file) {
    if (!file) die('użycie: planer tekst <id> <plik.txt>')
    const current = await findPublication(id)
    const { readFileSync } = await import('node:fs')
    await api('PATCH', `/publications/${id}`, { revision: current.revision, text: readFileSync(file, 'utf8').trim() })
    console.log(`zapisane: ${id}`)
  },

  async plik() {
    const ids = positional.slice(2)
    const file = ids.pop()
    if (!ids.length) die('użycie: planer plik <id...> <plik>')
    const { readFileSync } = await import('node:fs')
    const video = /\.mp4$/i.test(file)
    const content = video ? readFileSync(file) : await jpegOf(file)
    const uploaded = await api('POST', `/publications/${video ? 'videos' : 'images'}`, {
      content: content.toString('base64'),
      ...(video ? {} : { mediaType: 'image/jpeg' }),
    })
    for (const id of ids) {
      const { revision } = await findPublication(id)
      await api('PATCH', `/publications/${id}`, { revision, [video ? 'videoId' : 'imageId']: uploaded.id })
    }
    console.log(`${video ? 'zapisane wideo' : 'zapisana grafika'}: ${ids.join(', ')}`)
  },

  async uwaga(id, body) {
    if (!body) die('użycie: planer uwaga <id> "<tekst>"')
    await api('POST', `/publications/${id}/comments`, { body })
    console.log(`dodane: ${id}`)
  },

  async zalatwione(id) {
    await api('PATCH', `/publications/comments/${id}`, { resolved: true })
    console.log(`załatwione: ${id}`)
  },

  async oddaj() {
    const ids = positional.slice(2)
    await api('POST', '/publications/submit', { ids })
    console.log(`do akceptacji: ${ids.join(', ')}`)
  },
}

async function jpegOf(file) {
  const { execFileSync } = await import('node:child_process')
  const { mkdtempSync, readFileSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const folder = mkdtempSync(join(tmpdir(), 'planer-'))
  const target = join(folder, 'grafika.jpg')
  try {
    execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '90', file, '--out', target], { stdio: 'ignore' })
    return readFileSync(target)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

async function findPublication(id) {
  const board = await api('GET', '/publications/board?from=2020-01-01&to=2100-01-01')
  const found = [...board.planned, ...board.queue].find((p) => p.id === id)
  if (!found) die(`nie ma publikacji ${id}`)
  return found
}

async function show(resource, key) {
  const id = positional[1]
  if (!id) die(`użycie: ${resource.slice(0, -1)} <id>`)
  const [rec, acts] = await Promise.all([
    api('GET', `/${resource}/${id}`),
    api('GET', `/activities?${key}=${encodeURIComponent(id)}&limit=10`),
  ])
  if (json) return console.log(JSON.stringify({ record: rec, activities: acts }, null, 2))
  const { fields, ...rest } = rec
  console.log(JSON.stringify(rest, null, 2))
  if (fields) console.log('pola własne:', JSON.stringify(fields))
  const items = acts.entries || acts.items || acts.rows || acts
  console.log('--- ostatnie aktywności:')
  for (const a of Array.isArray(items) ? items : []) console.log(`  ${fmtDate(a.occurredAt || a.createdAt)}  ${a.type}  ${a.subject || ''} ${a.body ? '- ' + String(a.body).slice(0, 120).replace(/\n/g, ' ') : ''}`)
}

if (IS_CLI) {
  const cmd = positional[0]
  if (!cmd || !commands[cmd]) {
    console.error(`użycie: crm.mjs <${Object.keys(commands).join('|')}> ...  (patrz nagłówek pliku)`)
    process.exit(2)
  }
  commands[cmd]().catch((e) => die(e.message))
}
