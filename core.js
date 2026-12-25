// Lógica sem tela: cofre, histórico e cópia. Testada em test.mjs.
import * as ritmo from './ritmo.js'
const te = new TextEncoder()
const b64 = u => btoa(String.fromCharCode(...new Uint8Array(u)))
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0))
async function key(pass, salt) {
  const k = await crypto.subtle.importKey('raw', te.encode(pass), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}
export async function seal(pass, obj) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(pass, salt), te.encode(JSON.stringify(obj)))
  return [salt, iv, data].map(b64).join('.')
}
export async function unseal(pass, text) {
  const [salt, iv, data] = text.split('.').map(unb64)
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await key(pass, salt), data).catch(() => { throw Error('Senha incorreta') })
  return JSON.parse(new TextDecoder().decode(plain))
}

// opções como no menu de encaminhar do Telegram. As chaves são as gravadas no histórico.
export const DEFAULTS = { author: false, caption: true, preview: true, spoiler: false, media: true }
export function keyOf(f) {
  if (!f.media) return f.preview ? 'text' : 'plain'
  const np = f.preview ? '' : '-np'
  if (f.spoiler) return 'spoiler' + (f.caption ? '' : '-nc') + np
  if (f.author) return 'fwd'
  return (f.caption ? 'anon' : 'nocap') + np
}
// desfaz combinações impossíveis; a opção recém-tocada (changed) prevalece
export function fit(flags, changed) {
  const f = { ...flags }
  if (changed === 'author' && f.author) return { ...DEFAULTS, author: true }
  if (changed === 'spoiler' && f.spoiler) f.media = true
  if (changed === 'caption' && !f.caption) f.media = true
  if (!f.media) { f.spoiler = false; f.caption = true }
  if (!f.media || f.spoiler || !f.preview || !f.caption) f.author = false
  return f
}
const bools = [false, true]
export const METHODS = {}
for (const author of bools) for (const caption of bools) for (const preview of bools) for (const spoiler of bools) for (const media of bools) {
  const f = fit({ author, caption, preview, spoiler, media }), k = keyOf(f)
  const rebuild = !f.media || f.spoiler || !f.preview
  METHODS[k] = {
    flags: f, rebuild, textOnly: !f.media, noWebpage: !f.preview, spoiler: f.spoiler, noCaption: !f.caption,
    params: f.author ? {} : f.caption ? { noAuthor: true } : { noAuthor: true, noCaption: true },
    label: [f.author ? 'Com remetente' : 'Sem remetente', !f.caption && 'sem legenda', f.spoiler && 'com spoiler', !f.preview && 'sem prévia', !f.media && 'só texto'].filter(Boolean).join(', '),
  }
}

// ---- filtro por tipo: só mídias, que têm identificação própria e por isso nunca duplicam
export const FILTERS = { photo: 'fotos', video: 'vídeos', audio: 'áudios', file: 'outros arquivos' }
export const splitMethod = m => { const [base, list] = m.split('+'); return { base, only: list ? list.split('.') : [] } }
export function joinMethod(base, only = []) {
  const list = Object.keys(FILTERS).filter(k => only.includes(k))
  // todos os tipos marcados ainda exclui textos: continua sendo um filtro
  return list.length && !METHODS[base].textOnly ? `${base}+${list.join('.')}` : base
}
export const methodLabel = m => { const { base, only } = splitMethod(m); return METHODS[base].label + (only.length ? `, só ${only.map(k => FILTERS[k]).join(' e ')}` : '') }
const validMethod = m => { const { base, only } = splitMethod(m); return Object.hasOwn(METHODS, base) && joinMethod(base, only) === m }
export function mediaType(raw) {
  if (raw.media?.photo) return 'photo'
  const d = raw.media?.document
  if (!d) return null
  const a = d.attributes ?? []
  if (a.some(x => x._ === 'documentAttributeSticker' || x._ === 'documentAttributeCustomEmoji')) return null
  if (a.some(x => x._ === 'documentAttributeAudio')) return 'audio'
  return a.some(x => x._ === 'documentAttributeVideo' || x._ === 'documentAttributeAnimated') ? 'video' : 'file'
}
// nunca copiados: protegidos pelo autor, autodestrutivos (regra da API do Telegram) e a cópia do próprio histórico
export const BACKUP_NAME = 'tgcopy-historico.json'
export const forbidden = raw => !!(raw.noforwards || raw.media?.ttlSeconds
  || raw.media?.document?.attributes?.some(a => a._ === 'documentAttributeFilename' && /^tgcopy-historico.*\.json$/i.test(a.fileName)))

// link de mensagem copiado no Telegram: t.me/nome/123 ou t.me/c/123456/789 (com ou sem tópico)
export function parseLink(text) {
  const m = /^\s*(?:https?:\/\/)?(?:t\.me|telegram\.me)\/(c\/(\d+)|[A-Za-z]\w{3,31})((?:\/\d+){1,2})\/?(?:\?[^\s]*)?\s*$/.exec(text ?? '')
  if (!m) return null
  const msg = Number(m[3].split('/').at(-1))
  return m[2] ? { id: -1000000000000 - Number(m[2]), msg } : { username: m[1].toLowerCase(), msg }
}

// o último jeito usado neste caminho
export const remembered = (list, from, to) => matching(list, { from, to }).reduce((a, e) => !a || (e.at ?? 0) > (a.at ?? 0) ? e : a, null)?.method

// ---- histórico: { "origem>destino>método[+tipos]": { last, count, pend: [[ids]], old? } }
const HIST = 'hist'
export const hkey = (from, to, method) => `${from}>${to}>${method}`
export function load(store) {
  const h = JSON.parse(store.getItem(HIST) || '{}')
  return Array.isArray(h) ? upgrade(store, h) : h
}
// formato da Sessão 79: lista de pares, ponto de retomada em "cp:…" e mídias em "dd:destino"
function upgrade(store, pairs) {
  const h = {}
  for (const { ck, from, to } of pairs) {
    const last = Number(store.getItem(ck) || 0), media = JSON.parse(store.getItem('dd:' + to) || '[]')
    if (last || media.length) h[hkey(from, to, 'anon')] = { last, count: 0, pend: [], media, old: true }
  }
  save(store, h) // grava o novo antes de remover o antigo
  for (const { ck, to } of pairs) { store.removeItem(ck); store.removeItem('dd:' + to) }
  return h
}
// sem espaço no aparelho, o registro de envio é sacrificado: perder o histórico causaria repetições
const save = (store, h) => {
  const v = JSON.stringify(h)
  try { store.setItem(HIST, v) } catch { store.removeItem('ratelog'); store.setItem(HIST, v) }
}
export function entries(store) {
  return Object.entries(load(store)).map(([k, v]) => {
    const [from, to, method] = k.split('>')
    return { key: k, from: Number(from), to: Number(to), method, ...v }
  })
}
export const matching = (list, { chat, from, to, method }) => list.filter(e =>
  chat !== undefined ? e.from === chat || e.to === chat
    : e.from === from && e.to === to && (method === undefined || e.method === method))
export function remove(store, keys) {
  const h = load(store)
  for (const k of keys) delete h[k]
  save(store, h)
}
const isInt = n => Number.isSafeInteger(n) && n >= 0
// ---- grupos: [{ name, ids: [destinos] }]; um destino fica em no máximo um grupo
export const groups = store => JSON.parse(store.getItem('groups') || '[]')
const saveGroups = (store, g) => store.setItem('groups', JSON.stringify(g))
export const groupOf = (store, id) => groups(store).find(g => g.ids.includes(id))
export function addGroup(store, name) {
  const g = groups(store), clean = name.trim()
  if (!clean) throw Error('Dê um nome ao grupo')
  if (g.some(x => x.name.toLocaleLowerCase() === clean.toLocaleLowerCase())) throw Error('Já existe um grupo com esse nome')
  saveGroups(store, [...g, { name: clean, ids: [] }])
}
export const removeGroup = (store, name) => saveGroups(store, groups(store).filter(g => g.name !== name))
// põe o chat no grupo (tirando de outro); com name vazio, só tira
export function setGroup(store, id, name) {
  const g = groups(store)
  for (const x of g) x.ids = x.ids.filter(i => i !== id)
  if (name) g.find(x => x.name === name).ids.push(id)
  saveGroups(store, g)
}

// junta um arquivo de outro aparelho: vale sempre o registro que foi mais longe
export function merge(store, text) {
  let data
  try { data = JSON.parse(text) } catch { throw Error('Arquivo inválido') }
  const h = load(store), incoming = data?.tgcopy === 1 ? Object.entries(data.hist ?? {}) : null
  if (!incoming) throw Error('Este arquivo não é um histórico do TG Copy')
  for (const [k, v] of incoming) {
    const ok = /^-?\d+>-?\d+>[a-z.+-]+$/.test(k) && validMethod(k.split('>')[2]) && isInt(v?.last) && isInt(v.count) && Array.isArray(v.pend) && v.pend.every(u => Array.isArray(u) && u.every(isInt))
      && (v.media === undefined || Array.isArray(v.media) && v.media.every(x => /^-?\d+$/.test(x)))
    if (!ok) throw Error('Arquivo inválido')
    const media = [...new Set([...h[k]?.media ?? [], ...v.media ?? []])]
    const { last, count, pend, old, at } = v
    if (!h[k] || last > h[k].last) h[k] = { last, count, pend, ...(old === true && { old }), ...(Number.isFinite(at) && { at }) }
    if (media.length) h[k] = { ...h[k], media }
  }
  const extra = data.groups ?? []
  if (!Array.isArray(extra) || !extra.every(g => typeof g?.name === 'string' && g.name.trim() && Array.isArray(g.ids) && g.ids.every(Number.isSafeInteger))) throw Error('Arquivo inválido')
  save(store, h)
  ritmo.adopt(store, data.ritmo)
  // o que já está agrupado neste aparelho prevalece
  for (const { name, ids } of extra) {
    let g = groups(store).find(x => x.name.toLocaleLowerCase() === name.trim().toLocaleLowerCase())
    if (!g) { addGroup(store, name); g = groups(store).at(-1) }
    for (const id of ids) if (!groupOf(store, id)) setGroup(store, id, g.name)
  }
  return incoming.length
}
export const dump = store => JSON.stringify({ tgcopy: 1, hist: load(store), groups: groups(store), ritmo: ritmo.state(store) })

// pontos de retomada da versão anterior (só o último ID, sem contagem)
export const legacyKey = async (from, to) => 'cp:' + b64(await crypto.subtle.digest('SHA-256', te.encode(from + ':' + to)))
export async function adoptLegacy(store, from, to) {
  const old = await legacyKey(from, to), last = Number(store.getItem(old) || 0)
  if (!last) return
  const h = load(store), k = hkey(from, to, 'anon')
  if (!h[k]) { h[k] = { last, count: 0, pend: [], old: true }; save(store, h) }
  store.removeItem(old)
}

// unidade = mensagem solta ou álbum inteiro
export function units(msgs) {
  const out = []
  msgs.forEach((m, i) => { m.g && msgs[i - 1]?.g === m.g ? out.at(-1).push(m.id) : out.push([m.id]) })
  return out
}
export function pack(list, size = 100) {
  const out = []
  let cur = [], n = 0
  for (const u of list) {
    if (cur.length && n + u.length > size) { out.push(cur); cur = []; n = 0 }
    cur.push(u)
    n += u.length
  }
  if (cur.length) out.push(cur)
  return out
}
export const batches = (msgs, size) => pack(units(msgs), size).map(b => b.flat())

// identifica a foto ou o arquivo, para não repetir no mesmo destino
const mediaKey = raw => { const x = raw.media?.document ?? raw.media?.photo; return x?.id ? String(x.id) : null }

// só é "sem resposta" quando o Telegram mandou o resultado completo e nele não há voto nem gabarito
const unanswered = ({ media: x }) => !!(x?._ === 'messageMediaPoll' && x.poll?.quiz && !x.poll.creator && x.results && !x.results.min && !x.results.results?.some(r => r.chosen || r.correct))

// envio remontado: a mensagem vai como nova, lida de novo agora (a referência da mídia expira)
async function rebuild({ get, tg, from, to, ids, how, randomId, silent }) {
  const msgs = (await get(ids)).filter(Boolean).map(m => m.raw)
  const entities = r => (r.entities ?? []).filter(e => e._ !== 'messageEntityMentionName')
  const file = r => {
    const kind = r.media?._ === 'messageMediaPhoto' ? 'photo' : r.media?._ === 'messageMediaDocument' ? 'document' : null
    const x = kind && r.media[kind]
    if (!x?.accessHash) return null
    const id = { _: kind === 'photo' ? 'inputPhoto' : 'inputDocument', id: x.id, accessHash: x.accessHash, fileReference: x.fileReference }
    return { _: kind === 'photo' ? 'inputMediaPhoto' : 'inputMediaDocument', id, spoiler: how.spoiler && (kind === 'photo' || /^(image|video)\//.test(x.mimeType)) }
  }
  const caption = r => how.noCaption ? '' : r.message ?? ''
  // enquete, contato, localização etc. seguem como o objeto original, como no terminal
  const sticker = r => !how.textOnly && r.media?.document?.attributes?.some(a => a._ === 'documentAttributeSticker')
  const rich = r => r.media && (sticker(r) || !['messageMediaPhoto', 'messageMediaDocument', 'messageMediaWebPage', 'messageMediaEmpty'].includes(r.media._))
  const forward = list => () => tg.forwardMessagesById({ fromChatId: from, toChatId: to, messages: list, noAuthor: true, ...(silent && { silent }) })
  const call = req => () => tg.call(silent ? { ...req, silent } : req)
  const sent = [], steps = []
  const text = r => {
    if (!r.message) return
    sent.push(r.id)
    steps.push(call({ _: 'messages.sendMessage', peer: to, message: r.message, entities: entities(r), noWebpage: how.noWebpage, randomId: randomId() }))
  }
  const album = !how.textOnly && msgs.length > 1 && msgs.every(file)
  if (album) {
    sent.push(...msgs.map(r => r.id))
    steps.push(call({ _: 'messages.sendMultiMedia', peer: to, multiMedia: msgs.map(r => ({ _: 'inputSingleMedia', media: file(r), message: caption(r), entities: how.noCaption ? [] : entities(r), randomId: randomId() })) }))
  } else for (const r of msgs) {
    if (rich(r)) { sent.push(r.id); steps.push(forward([r.id])) }
    else if (!how.textOnly && file(r)) {
      sent.push(r.id)
      steps.push(call({ _: 'messages.sendMedia', peer: to, media: file(r), message: caption(r), entities: how.noCaption ? [] : entities(r), randomId: randomId() }))
    } else text(r)
  }
  return { sent, steps }
}

// erros que atingem só uma mensagem: ela vira pendência e o resto continua
const ITEM_ERROR = /MESSAGE_ID_INVALID|MSG_ID_INVALID|MEDIA_EMPTY|MEDIA_INVALID|MEDIA_FILE_INVALID|GROUPED_MEDIA_INVALID|QUIZ_ANSWER_MISSING|BROADCAST_PUBLIC_VOTERS_FORBIDDEN|CHAT_SEND_\w+_FORBIDDEN|PAYMENT_UNSUPPORTED|MEDIA_CAPTION_TOO_LONG|MESSAGE_TOO_LONG/
const DAY = 86400000
// Sessão 90: registro de ritmo para ajuste futuro, BAIXADO pela pessoa. Só números e códigos
// de erro do Telegram: nunca nomes, IDs de chat, telefone, textos de mensagem ou chaves.
export const BUILD = 23
const LOG_MAX = 5000
// Sessão 99: o registro é desligado por padrão, vence em 30 dias e sai com um resumo.
export const LOG_DAYS = 30
export const logging = store => store.getItem('logon') === '1'
const readLog = store => { try { const l = JSON.parse(store.getItem('ratelog')); return Array.isArray(l) ? l : [] } catch { return [] } }
const unexpired = (list, now) => list.filter(e => e?.t >= now / 1000 - LOG_DAYS * 86400)
export function pruneLog(store, now = Date.now()) {
  const all = readLog(store), kept = unexpired(all, now)
  if (kept.length === all.length) return
  if (kept.length) store.setItem('ratelog', JSON.stringify(kept))
  else store.removeItem('ratelog')
}
const summarize = list => {
  const r = { envios: 0, mensagens: 0, pausas: 0, erros: {} }
  for (const e of list) {
    if (e.e === 'envio') { r.envios++; r.mensagens += e.n ?? 0 }
    else if (e.e === 'pausa') r.pausas++
    else if (e.cod) r.erros[e.cod] = (r.erros[e.cod] ?? 0) + 1
  }
  return r
}
// Sessão 99: apaga o que o app guardou no aparelho. Só as chaves dele: o endereço github.io é
// compartilhado. A proteção da conta (ritmo, janela, bloqueios ainda válidos) fica: não identifica chats.
const OWN = /^(vault|hist|groups|ratelog|logon|job|hide|hidewait|silent|cloudauto|cloudid|next|cp:.*|dd:.*|cool:.*)$/
export function eraseAll(store, now = Date.now()) {
  const keys = Array.from({ length: store.length }, (_, i) => store.key(i))
  for (const k of keys) if (OWN.test(k) && !(k.startsWith('cool:') && Number(store.getItem(k)) > now)) store.removeItem(k)
}
// Sessão 93: lista fechada. Campo ou valor fora dela não é gravado nem exportado.
const NUM = 't v total lvl n ms gap lo hi s rec15 http enviadas repetidas recusadas pendentes lidas leitura dur tentativa origens protegidas texto foto arquivo enquete outro velocidade teto cota hora de para espera'.split(' ')
const TEXT = { e: /^(inicio|envio|erro|repetir|lento|parada|fim|falha|pausa|ajuste|oculto|visivel|offline|online)$/, motivo: /^(subiu|pausa)$/, cod: /^[A-Z][A-Z0-9_%]{1,60}$/, met: /^(remontado|encaminhar)$/, etapa: /^(leitura|envio)$/, tipo: /^(texto|foto|arquivo|enquete|outro)$/ }
const clean = ev => Object.fromEntries(Object.entries(ev ?? {}).filter(([k, v]) =>
  NUM.includes(k) ? Number.isFinite(v) : k === 'movel' ? typeof v === 'boolean' : k === 'modo' ? Object.hasOwn(METHODS, v) : Object.hasOwn(TEXT, k) && TEXT[k].test(v)))
const kind = raw => ({ messageMediaPhoto: 'foto', messageMediaDocument: 'arquivo', messageMediaPoll: 'enquete', messageMediaWebPage: 'texto', messageMediaEmpty: 'texto' })[raw.media?._] ?? (raw.media ? 'outro' : 'texto')
export const logEvent = (store, ev, now = Date.now) => {
  if (!logging(store)) return
  let l = unexpired(readLog(store), now())
  l.push(clean({ t: Math.round(now() / 1000), ...ev }))
  if (l.length > LOG_MAX) l = l.slice(-LOG_MAX)
  try { store.setItem('ratelog', JSON.stringify(l)) } catch {}
}
const safeCode = c => /^[A-Z][A-Z0-9_%]{1,60}$/.test(c || '') ? c : 'OUTRO'
export const dumpLog = store => {
  let ev = readLog(store).map(clean)
  const t0 = ev[0]?.t ?? 0 // tempo relativo: não revela data nem horário de uso
  ev = ev.map(x => ({ ...x, t: x.t - t0 }))
  return JSON.stringify({ tgcopy_registro: 2, versao: BUILD, aviso: 'Sem nomes, IDs, telefone ou textos. t = segundos desde o primeiro evento; n = mensagens; ms = duração da chamada; velocidade = mensagens por minuto; cota = pedidos por hora; hora = pedidos na última hora; espera em ms.', aprendido: ritmo.status(store), resumo: summarize(ev), eventos: ev })
}
// pausa do Telegram: o ritmo aprende e a mudança vai para o registro
function slowDown(store, seconds, now, severe = false) {
  const change = ritmo.flood(store, seconds, now(), severe)
  if (change) logEvent(store, { e: 'ajuste', motivo: 'pausa', ...change, s: seconds }, now)
}
// Sessão 94: a mtcute espera sozinha as pausas curtas; aqui o app fica sabendo delas
export function noteRpc(store, method, message, now = Date.now) {
  const wait = /^FLOOD_(?:PREMIUM_)?WAIT_(\d+)$/.exec(message ?? '')
  if (!wait) return
  const sending = /^messages\.(send|forward)/.test(method)
  logEvent(store, { e: 'pausa', etapa: sending ? 'envio' : 'leitura', s: Number(wait[1]) }, now)
  if (sending) slowDown(store, Number(wait[1]), now)
}
const PLAIN = {
  CHAT_WRITE_FORBIDDEN: 'Você não pode escrever no destino',
  CHANNEL_PRIVATE: 'Você não tem mais acesso a um dos chats',
  USER_BANNED_IN_CHANNEL: 'Sua conta foi banida nesse chat',
  CHAT_ADMIN_REQUIRED: 'É preciso ser administrador do destino',
  USER_IS_BLOCKED: 'O destinatário bloqueou você',
  CHAT_FORWARDS_RESTRICTED: 'A origem não permite encaminhar o conteúdo',
  PEER_FLOOD: 'O Telegram limitou sua conta por excesso de envios',
}

// erros que dizem respeito só a uma origem: com várias, as outras continuam
const SOURCE_SEND_ERROR = /CHAT_FORWARDS_RESTRICTED/

// sources: várias origens para o mesmo destino, uma depois da outra. Sem ele, vale o par from/key.
export async function copy({ tg, from, to, sources, method = 'anon', key, store, startAfter = 0, since = 0, silent = false, randomId, stop, sleep, confirm = async () => true, log = () => {}, progress = () => {}, now = Date.now }) {
  const list = sources ?? [{ from, key, method }]
  if (!list.length) throw Error('Escolha a origem')
  const blocked = Number(store.getItem('quarantine') || 0) - now()
  if (blocked > 0) throw Error(`O Telegram limitou sua conta. Cópias pausadas por mais ${Math.ceil(blocked / 3600000)}h`)
  const dest = list[0].key.split('>')[1], cool = Number(store.getItem('cool:' + dest) || 0) - now()
  if (cool > 0) throw Error(`Muitas pausas seguidas neste destino. Volte em ${ritmo.duration(Math.ceil(cool / 60000))}`)
  const many = list.length > 1
  const whyOf = e => e.text || e.message
  const fail = step => e => { const why = whyOf(e); logEvent(store, { e: 'falha', etapa: step.includes('ler') ? 'leitura' : 'envio', cod: safeCode(String(why).replace(/%d|\d+/g, 'N')) }, now); const wait = e.seconds && `O Telegram pediu para esperar ${ritmo.duration(Math.ceil(e.seconds / 60))}. Tente de novo depois`
    throw Error(`${step}: ${wait || (PLAIN[why] ?? why)}`) }
  let status = 'Aguardando'
  const clock = ms => `${Math.floor(ms / 60000)}:${String(Math.ceil(ms / 1000) % 60).padStart(2, '0')}`
  // pausas longas mostram contagem regressiva, para não parecer travado
  const pause = async ms => {
    // pelo relógio: em aba escondida o navegador atrasa os temporizadores
    for (const long = ms > 5000, end = Date.now() + ms; ms > 0 && !stop(); ms = Math.min(ms - 1000, end - Date.now())) {
      if (long) log(`${status} · próximo envio em ${clock(Math.floor(ms / 1000) * 1000)}`)
      await sleep(Math.min(ms, 1000))
    }
  }

  // ---- 1ª parte: ler todas as origens, para confirmar uma vez só
  const started = now(), plans = [], failed = []
  let protegidas = 0
  for (const [index, src] of list.entries()) {
    const { base, only } = splitMethod(src.method ?? method), how = METHODS[base]
    if (how.textOnly && only.length) throw Error('Somente texto não combina com filtro de mídia')
    const h = load(store), rec = h[src.key] ?? { last: 0, count: 0, pend: [] }
    // com filtro, também não volta ao que a cópia completa já levou
    const full = only.length ? h[src.key.split('+')[0]]?.last ?? 0 : 0
    const after = Math.max(rec.last, startAfter, full)
    const msgs = [], media = new Map(), kinds = new Map(), where = many ? `Origem ${index + 1} de ${list.length}` : ''
    // folga entre uma origem e outra, para a leitura não virar rajada
    if (index) await pause(450)
    if (stop()) return log('Parado. Nada foi enviado.')
    let skipped = 0
    try {
      let read = 0
      for await (const m of tg.iterHistory(src.from, { minId: after, limit: Infinity })) {
        if (stop()) return log('Parado. Nada foi enviado.')
        // do mais novo para o mais antigo: passou da data, o resto também passou
        if (since && m.raw.date * 1000 < since) break
        const type = only.length ? mediaType(m.raw) : null
        if (m.id > after && m.raw._ !== 'messageService' && (!only.length || only.includes(type))) {
          if (forbidden(m.raw)) skipped++
          else msgs.push({ id: m.id, g: m.raw.groupedId ? String(m.raw.groupedId) : null })
        }
        kinds.set(m.id, kind(m.raw))
        if (!how.textOnly && mediaKey(m.raw)) media.set(m.id, mediaKey(m.raw))
        // mesma folga de leitura do terminal (0,3 a 0,6 s a cada 100)
        if (++read % 100 === 0) { log(`${where ? where + ' · ' : ''}Lendo: ${msgs.length} novas`); await pause(450) }
      }
    } catch (e) {
      if (!many || e.seconds || !(e.code === 400 || e.code === 403 || e.text)) fail('Ao ler a origem')(e)
      logEvent(store, { e: 'falha', etapa: 'leitura', cod: safeCode(String(whyOf(e)).replace(/%d|\d+/g, 'N')) }, now)
      failed.push(src.from)
      continue
    }
    msgs.sort((a, b) => a.id - b.id)
    protegidas += skipped
    plans.push({ ...src, base, only, how, msgs, media, kinds, pend: rec.pend, index, protected: skipped })
  }
  const leitura = now() - started
  for (const p of plans) {
    // pendências vão uma unidade por vez; remontado vai uma mensagem (ou álbum) por vez
    p.queue = [...p.pend.map(u => [u]), ...pack(units(p.msgs), p.how.rebuild ? 1 : 100)]
    p.total = p.queue.flat(2).length
  }
  const total = plans.reduce((s, p) => s + p.total, 0)
  if (!total) {
    log(failed.length ? `Nada novo. Não foi possível ler ${failed.length} origem(ns).` : 'Nada novo para copiar.' + (protegidas ? ` Protegidas ignoradas: ${protegidas}.` : ''))
    return true
  }
  const minutes = ritmo.estimate(store, plans.flatMap(p => p.queue.map(b => b.flat().length)), now())
  const summary = {
    fresh: plans.reduce((s, p) => s + p.msgs.length, 0), pending: plans.reduce((s, p) => s + p.pend.flat().length, 0), minutes, protected: protegidas, failed,
    per: plans.map(p => ({ from: p.from, method: p.method ?? method, fresh: p.msgs.length, pending: p.pend.flat().length })),
  }
  if (!await confirm(summary)) return log('Cancelado. Nada foi enviado.')

  // ---- 2ª parte: enviar. Ritmo, pausas e contagens valem para o conjunto
  const floods = []
  let lastSend = 0, done = 0, refused = 0, dups = 0, quiz = 0, seen = 0
  const counts = {}
  for (const p of plans) for (const m of p.msgs) counts[p.kinds.get(m.id)] = (counts[p.kinds.get(m.id)] ?? 0) + 1
  const began = now(), dur = () => Math.round((now() - began) / 1000)
  logEvent(store, { e: 'inicio', v: BUILD, modo: plans[0].base, total, lidas: summary.fresh, pendentes: summary.pending, origens: plans.length, protegidas, leitura, velocidade: ritmo.status(store, now()).rate, movel: globalThis.navigator?.userAgentData?.mobile, ...counts }, now)

  for (const plan of plans) {
    const { from, key, how, media, kinds, msgs, queue, pend } = plan
    const where = many ? `Origem ${plan.index + 1} de ${list.length} · ` : ''
    // mídias que este destino (ou o grupo dele) já recebeu com o mesmo resultado visual, de qualquer origem
    const mates = groupOf(store, Number(dest))?.ids ?? [Number(dest)]
    const known = new Set(Object.entries(load(store)).filter(([k]) => { const [, t, m] = k.split('>'); return splitMethod(m).base === plan.base && mates.includes(Number(t)) }).flatMap(([, v]) => v.media ?? []))
    const repeated = ids => {
      const seen = new Set()
      return ids.filter(id => { const k = media.get(id); if (!k) return false; const dup = known.has(k) || seen.has(k); seen.add(k); return dup })
    }

    // pendências: relê para saber a mídia e para esquecer as apagadas na origem
    // quiz já recusado e ainda sem resposta na origem: não adianta pedir de novo ao Telegram
    const gone = new Set(), locked = new Set(), old = pend.flat()
    try {
      for (let i = 0; i < old.length; i += 100) {
        const ids = old.slice(i, i + 100), found = await tg.getMessages(from, ids)
        ids.forEach((id, n) => {
          const raw = found[n]?.raw
          if (!raw || raw._ === 'messageEmpty' || forbidden(raw)) gone.add(id)
          else if (!how.textOnly && mediaKey(raw)) media.set(id, mediaKey(raw))
          else if (!how.textOnly && unanswered(raw)) locked.add(id)
        })
      }
    } catch (e) { fail('Ao ler a origem')(e) }

    // relê antes de gravar, para não desfazer mudanças feitas fora desta cópia
    const commit = (unitList, sent, skip = []) => {
      const h = load(store), r = h[key] ?? { last: 0, count: 0, pend: [] }
      const ids = new Set(unitList.flat())
      r.pend = r.pend.filter(u => !u.some(id => ids.has(id)))
      if (sent) {
        r.count += ids.size - skip.length
        const keys = [...ids].filter(id => !skip.includes(id) && media.has(id)).map(id => media.get(id))
        for (const k of keys) known.add(k)
        if (keys.length) r.media = [...new Set([...r.media ?? [], ...keys])]
      } else r.pend.push(...unitList)
      r.last = Math.max(r.last, ...ids)
      r.at = now()
      h[key] = r
      save(store, h)
    }
    // envio remontado: lê até 100 de uma vez (metade dos pedidos); vale 10 min, pois a referência da mídia expira
    const cache = new Map()
    const get = async ids => {
      if (ids.some(id => !(now() - cache.get(id)?.at < 600000))) {
        const want = [...new Set([...ids, ...queue.flat(2)])].slice(0, 100)
        const found = await tg.getMessages(from, want), at = now()
        want.forEach((id, i) => cache.set(id, { m: found[i], at }))
      }
      // protegida depois da leitura inicial também não sai
      return ids.map(id => cache.get(id).m).filter(m => m && !forbidden(m.raw))
    }
    // devolve os IDs que de fato saíram, ou null se foi parado
    const send = async ids => {
      const full = ritmo.room(store, now())
      if (full > 0) { status = 'Limite por hora que o app aprendeu foi atingido'; await pause(full) }
      // vale também entre uma cópia e a seguinte
      await pause(Number(store.getItem('next') || 0) - now())
      if (stop()) return null
      const t0 = now()
      const { sent, steps } = how.rebuild ? await rebuild({ get, tg, from, to, ids, how, randomId, silent })
        : { sent: ids, steps: [() => tg.forwardMessagesById({ fromChatId: from, toChatId: to, messages: ids, ...how.params, ...(silent && { silent }) })] }
      let tries = 0
      for (let n = 0; n < steps.length;) {
        // um envio já começado vai até o fim, para não sair pela metade
        if (stop() && !n) return null
        // só avisa: repetir um envio sem resposta poderia duplicar
        const slow = setTimeout(() => logEvent(store, { e: 'lento', n: ids.length }, now) ?? log('O Telegram não responde há 30 s. Mantenha o app aberto e a tela ligada.'), 30000)
        try {
          // o aviso vale só enquanto o pedido está no ar, não durante uma pausa pedida depois
          try { await steps[n]() } finally { clearTimeout(slow) }
          n++
        } catch (e) {
          const why = whyOf(e)
          // o Telegram já recebeu este mesmo pedido: não é erro
          if (why === 'RANDOM_ID_DUPLICATE') { n++; continue }
          // falha passageira do servidor: tenta de novo, cada vez mais devagar
          if ((e.code === 500 || e.code === -503) && ++tries < 5) { logEvent(store, { e: 'repetir', http: e.code, tentativa: tries }, now); await pause(3000 * 2 ** tries); continue }
          logEvent(store, { e: 'erro', tipo: kinds.get(ids[0]), cod: safeCode(why.replace(/%d|\d+/g, 'N')), s: e.seconds ?? null, velocidade: ritmo.status(store, now()).rate, n: ids.length, rec15: floods.filter(x => now() - x < 900000).length, http: e.code ?? null }, now)
          if (e.seconds && !/SLOWMODE/.test(why) || /PEER_FLOOD/.test(why)) slowDown(store, e.seconds || DAY / 1000, now, /PEER_FLOOD/.test(why))
          const severe = /PEER_FLOOD/.test(why) || e.seconds > 3600
          if (severe) store.setItem('quarantine', now() + DAY)
          if (severe || !e.seconds) throw e
          if (!/SLOWMODE/.test(why) && floods.push(now()) && floods.filter(t => now() - t < 900000).length >= 3) {
            store.setItem('cool:' + dest, now() + 4 * 3600000)
            throw Error('3 pausas em 15 minutos: destino suspenso por 4h')
          }
          log(`O Telegram pediu uma pausa de ${e.seconds}s…`)
          status = 'O Telegram pediu uma pausa'
          // depois de uma pausa longa, o limite do Telegram costuma demorar mais que o avisado para abrir:
          // voltar no segundo exato gerou 3 novas pausas seguidas e suspendeu o destino (registro real)
          const margin = e.seconds >= 300 ? Math.min(300, e.seconds / 4) : 0
          const wait = (e.seconds + margin + 2 + Math.random() * 3) * 1000
          await (n ? sleep(wait) : pause(wait))
        }
      }
      const gap = lastSend ? Math.round((t0 - lastSend) / 1000) : null
      lastSend = now()
      // cada pedido conta na cota da hora
      for (let i = 1; i < steps.length; i++) ritmo.count(store, 0, now())
      const change = ritmo.ok(store, sent.length, now())
      if (change) logEvent(store, { e: 'ajuste', motivo: 'subiu', ...change }, now)
      const { rate, cap, used } = ritmo.status(store, now()), espera = Math.round(ritmo.interval(store, sent.length, now()))
      logEvent(store, { e: 'envio', tipo: kinds.get(sent[0]), n: sent.length, ms: now() - t0, gap, velocidade: rate, cota: cap, hora: used, espera, met: how.rebuild ? 'remontado' : 'encaminhar' }, now)
      // o intervalo conta do início do envio: o tempo da própria chamada não é esperado duas vezes.
      // Se a chamada demorou (espera automática, rede ruim, app suspenso), conta do fim.
      // já enviado: uma falha aqui não pode impedir a gravação no histórico (repetiria o envio)
      try { store.setItem('next', (now() - t0 < 3000 ? t0 : now()) + espera) } catch {}
      return sent
    }

    while (queue.length) {
      const whole = queue.shift()
      const held = whole.filter(u => u.some(id => locked.has(id))), batch = whole.filter(u => !held.includes(u))
      // só depois do que foi enviado: gravar antes avançaria o ponto de retomada sobre o que ainda falta
      const keep = () => { if (held.length) { commit(held, false); refused += held.flat().length; quiz += held.flat().length } }
      // decidido na hora do envio: se o primeiro exemplar for recusado, o repetido ainda tem a sua vez
      const repeats = repeated(batch.flat()), ids = batch.flat().filter(id => !repeats.includes(id) && !gone.has(id))
      try {
        const sent = ids.length ? await send(ids) : []
        if (!sent) { logEvent(store, { e: 'parada', enviadas: done, dur: dur() }, now); return log(`Parado. Enviadas agora: ${done}.`) }
        // repetidas e as sem nada a enviar contam como vistas, não como enviadas
        if (batch.length) commit(batch, true, batch.flat().filter(id => !sent.includes(id)))
        keep()
        done += sent.length
        dups += repeats.length
      } catch (e) {
        const why = whyOf(e)
        if (!ITEM_ERROR.test(why)) {
          if (!many || !SOURCE_SEND_ERROR.test(why)) fail('Ao enviar ao destino')(e)
          failed.push(from)
          seen += whole.flat().length + queue.flat(2).length
          break
        }
        if (batch.length > 1) { queue.unshift(...whole.map(u => [u])); await pause(3000); continue }
        // Sessão 91: um pedido recusado também conta no ritmo, para não disparar em rajada
        ritmo.count(store, 0, now())
        store.setItem('next', now() + ritmo.interval(store, 1, now()))
        if (/QUIZ_ANSWER_MISSING/.test(why)) quiz += batch.flat().length
        commit(batch, false)
        keep()
        refused += batch.flat().length
      }
      seen += whole.flat().length
      status = `${where}Copiadas ${done} de ${total}`
      log(status)
      progress(seen, total)
    }
  }
  logEvent(store, { e: 'fim', enviadas: done, repetidas: dups, recusadas: refused, dur: dur() }, now)
  log(`Concluído. Enviadas: ${done}.` + (dups ? ` Repetidas ignoradas: ${dups}.` : '') + (protegidas ? ` Protegidas ou temporárias ignoradas: ${protegidas}.` : '') + (refused ? ` Recusadas pelo Telegram: ${refused} (serão tentadas de novo na próxima cópia).` : '') + (quiz ? ` Quizzes (${quiz}): responda a eles na origem antes de copiar de novo.` : '') + (failed.length ? ` Origens que falharam: ${failed.length}.` : ''))
  return true
}
