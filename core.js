// Lógica sem tela: cofre, histórico e cópia. Testada em test.mjs.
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

// ---- histórico: { "origem>destino>método": { last, count, pend: [[ids]], old? } }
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
    const ok = /^-?\d+>-?\d+>[a-z-]+$/.test(k) && Object.hasOwn(METHODS, k.split('>')[2]) && isInt(v?.last) && isInt(v.count) && Array.isArray(v.pend) && v.pend.every(u => Array.isArray(u) && u.every(isInt))
      && (v.media === undefined || Array.isArray(v.media) && v.media.every(x => /^-?\d+$/.test(x)))
    if (!ok) throw Error('Arquivo inválido')
    const media = [...new Set([...h[k]?.media ?? [], ...v.media ?? []])]
    if (!h[k] || v.last > h[k].last) h[k] = v
    if (media.length) h[k] = { ...h[k], media }
  }
  const extra = data.groups ?? []
  if (!Array.isArray(extra) || !extra.every(g => typeof g?.name === 'string' && g.name.trim() && Array.isArray(g.ids) && g.ids.every(Number.isSafeInteger))) throw Error('Arquivo inválido')
  save(store, h)
  // o que já está agrupado neste aparelho prevalece
  for (const { name, ids } of extra) {
    let g = groups(store).find(x => x.name.toLocaleLowerCase() === name.trim().toLocaleLowerCase())
    if (!g) { addGroup(store, name); g = groups(store).at(-1) }
    for (const id of ids) if (!groupOf(store, id)) setGroup(store, id, g.name)
  }
  return incoming.length
}
export const dump = store => JSON.stringify({ tgcopy: 1, hist: load(store), groups: groups(store) })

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
async function rebuild({ tg, from, to, ids, how, randomId }) {
  const msgs = (await tg.getMessages(from, ids)).filter(Boolean).map(m => m.raw)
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
  const forward = list => () => tg.forwardMessagesById({ fromChatId: from, toChatId: to, messages: list, noAuthor: true })
  const call = req => () => tg.call(req)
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
// ritmo do programa do terminal: 1,5 a 3 s por mensagem enviada, inclusive em lote
export const PACE = [1500, 3000]
// Sessão 89: ritmo adaptativo. Parte do ritmo acima (o piso de segurança) e só acelera,
// em 4 degraus, a cada 100 mensagens enviadas SEM nenhuma pausa do Telegram, até
// PACE_FAST (cerca de +50%: ~36 por minuto). Qualquer pausa volta ao piso e trava a
// aceleração por 30 min. Teto escolhido porque o histórico do terminal (v115.0) mostrou
// FloodWait médio de 22,7 min com ~100 msgs/min; o sustentado seguro observado ali é ~20-30/min.
export const PACE_FAST = [750, 1500]
// Sessão 92: degraus. Até o 4 já validado com 4.157 envios sem pausa; 5 e 6 são sondagem (~47 e ~53/min),
// bem abaixo dos ~100/min que causaram FloodWait no terminal.
const LADDER = [PACE, [1375, 2750], [1250, 2500], [1125, 2250], [1000, 2000], [850, 1700], PACE_FAST]
const CALM_MS = 30 * 60000, CAP_MS = 7 * DAY
const need = lvl => lvl < 4 ? 100 : 500
// Sessão 95: o intervalo passou a contar do INÍCIO do envio, o que aumenta o ritmo real.
// Degrau guardado pela contagem antiga (sem r: 2) recomeça no máximo no 3 e sobe de novo.
export const speedOf = store => {
  try {
    const s = JSON.parse(store.getItem('speed'))
    if (s && Number.isFinite(s.lvl)) {
      const same = s.r === 2
      return { lvl: Math.min(same ? LADDER.length - 1 : 3, Math.max(0, s.lvl)), ok: same && s.ok || 0, calm: s.calm || 0, cap: s.cap ?? LADDER.length - 1, capUntil: s.capUntil || 0, r: 2 }
    }
  } catch {}
  return { lvl: 0, ok: 0, calm: 0, cap: LADDER.length - 1, capUntil: 0, r: 2 }
}
export const paceNow = store => LADDER[speedOf(store).lvl]
export const speedUp = (store, n, now = Date.now) => {
  const s = speedOf(store), t = now()
  if (t < s.calm) return
  const top = t < s.capUntil ? s.cap : LADDER.length - 1
  s.ok += n
  while (s.lvl < top && s.ok >= need(s.lvl)) { s.ok -= need(s.lvl); s.lvl++ }
  if (s.lvl >= top) s.ok = 0
  store.setItem('speed', JSON.stringify(s))
}
// Sessão 90: registro de ritmo para ajuste futuro, BAIXADO pela pessoa. Só números e códigos
// de erro do Telegram: nunca nomes, IDs de chat, telefone, textos de mensagem ou chaves.
export const BUILD = 17
const LOG_MAX = 5000
// Sessão 93: lista fechada. Campo ou valor fora dela não é gravado nem exportado.
const NUM = 't v total lvl n ms gap lo hi s rec15 http enviadas repetidas recusadas pendentes lidas leitura dur tentativa texto foto arquivo enquete outro'.split(' ')
const TEXT = { e: /^(inicio|envio|erro|repetir|lento|parada|fim|falha|pausa|oculto|visivel|offline|online)$/, cod: /^[A-Z][A-Z0-9_%]{1,60}$/, met: /^(remontado|encaminhar)$/, etapa: /^(leitura|envio)$/, tipo: /^(texto|foto|arquivo|enquete|outro)$/ }
const clean = ev => Object.fromEntries(Object.entries(ev ?? {}).filter(([k, v]) =>
  NUM.includes(k) ? Number.isFinite(v) : k === 'movel' ? typeof v === 'boolean' : k === 'modo' ? Object.hasOwn(METHODS, v) : Object.hasOwn(TEXT, k) && TEXT[k].test(v)))
const kind = raw => ({ messageMediaPhoto: 'foto', messageMediaDocument: 'arquivo', messageMediaPoll: 'enquete', messageMediaWebPage: 'texto', messageMediaEmpty: 'texto' })[raw.media?._] ?? (raw.media ? 'outro' : 'texto')
export const logEvent = (store, ev, now = Date.now) => {
  let l = []
  try { l = JSON.parse(store.getItem('ratelog')) || [] } catch {}
  l.push(clean({ t: Math.round(now() / 1000), ...ev }))
  if (l.length > LOG_MAX) l = l.slice(-LOG_MAX)
  try { store.setItem('ratelog', JSON.stringify(l)) } catch {}
}
const safeCode = c => /^[A-Z][A-Z0-9_%]{1,60}$/.test(c || '') ? c : 'OUTRO'
export const dumpLog = store => {
  let ev = []
  try { ev = JSON.parse(store.getItem('ratelog')) || [] } catch {}
  ev = ev.map(clean)
  const t0 = ev[0]?.t ?? 0 // tempo relativo: não revela data nem horário de uso
  ev = ev.map(x => ({ ...x, t: x.t - t0 }))
  return JSON.stringify({ tgcopy_registro: 2, versao: BUILD, aviso: 'Sem nomes, IDs, telefone ou textos. t = segundos desde o primeiro evento; n = mensagens; ms = duração da chamada; lvl = degrau do ritmo (0-6); lo/hi = faixa de espera por mensagem em ms.', piso: PACE, teto: PACE_FAST, eventos: ev })
}
// após uma pausa do Telegram: volta ao piso e, por 7 dias, não retorna ao degrau em que ela ocorreu
export const speedReset = (store, now = Date.now) => {
  const s = speedOf(store), t = now(), old = t < s.capUntil ? s.cap : LADDER.length - 1
  const hit = s.lvl > 0
  store.setItem('speed', JSON.stringify({ lvl: 0, ok: 0, calm: t + CALM_MS, cap: hit ? Math.min(old, s.lvl - 1) : old, capUntil: hit ? t + CAP_MS : s.capUntil, r: 2 }))
}
// Sessão 94: a mtcute espera sozinha as pausas curtas; aqui o app fica sabendo delas
export function noteRpc(store, method, message, now = Date.now) {
  const wait = /^FLOOD_(?:PREMIUM_)?WAIT_(\d+)$/.exec(message ?? '')
  if (!wait) return
  const sending = /^messages\.(send|forward)/.test(method)
  logEvent(store, { e: 'pausa', etapa: sending ? 'envio' : 'leitura', s: Number(wait[1]) }, now)
  if (sending) speedReset(store, now)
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

export async function copy({ tg, from, to, method = 'anon', key, store, startAfter = 0, randomId, stop, sleep, confirm = async () => true, log = () => {}, progress = () => {}, now = Date.now }) {
  const blocked = Number(store.getItem('quarantine') || 0) - now()
  if (blocked > 0) throw Error(`O Telegram limitou sua conta. Cópias pausadas por mais ${Math.ceil(blocked / 3600000)}h`)
  const dest = key.split('>')[1], cool = Number(store.getItem('cool:' + dest) || 0) - now()
  if (cool > 0) throw Error(`Muitas pausas seguidas neste destino. Volte em ${Math.ceil(cool / 60000)} min`)
  const rec = load(store)[key] ?? { last: 0, count: 0, pend: [] }
  const after = Math.max(rec.last, startAfter), msgs = [], media = new Map()
  const fail = step => e => { const why = e.text || e.message; logEvent(store, { e: 'falha', etapa: step.includes('ler') ? 'leitura' : 'envio', cod: safeCode(String(why).replace(/\d+/g, 'N')) }, now); throw Error(`${step}: ${PLAIN[why] ?? why}`) }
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
  const started = now(), kinds = new Map()
  try {
    let read = 0
    for await (const m of tg.iterHistory(from, { minId: after, limit: Infinity })) {
      if (stop()) return log('Parado. Nada foi enviado.')
      if (m.id > after && m.raw._ !== 'messageService') msgs.push({ id: m.id, g: m.raw.groupedId ? String(m.raw.groupedId) : null })
      kinds.set(m.id, kind(m.raw))
      if (!METHODS[method].textOnly && mediaKey(m.raw)) media.set(m.id, mediaKey(m.raw))
      // mesma folga de leitura do terminal (0,3 a 0,6 s a cada 100)
      if (++read % 100 === 0) { log(`Lendo a origem: ${msgs.length} novas`); await pause(450) }
    }
  } catch (e) { fail('Ao ler a origem')(e) }
  msgs.sort((a, b) => a.id - b.id)
  const leitura = now() - started
  const retry = rec.pend.map(u => [u]) // pendências vão uma unidade por vez
  const how = METHODS[method]
  // remontado vai uma mensagem (ou álbum) por vez
  const queue = [...retry, ...pack(units(msgs), how.rebuild ? 1 : 100)]
  const total = queue.flat(2).length
  if (!total) { log('Nada novo para copiar.'); return true }
  if (!await confirm({ fresh: msgs.length, pending: rec.pend.flat().length })) return log('Cancelado. Nada foi enviado.')

  // mídias que este destino (ou o grupo dele) já recebeu com o mesmo resultado visual, de qualquer origem
  const mates = groupOf(store, Number(dest))?.ids ?? [Number(dest)]
  const known = new Set(Object.entries(load(store)).filter(([k]) => { const [, t, how] = k.split('>'); return how === method && mates.includes(Number(t)) }).flatMap(([, v]) => v.media ?? []))
  const repeated = ids => {
    const seen = new Set()
    return ids.filter(id => { const k = media.get(id); if (!k) return false; const dup = known.has(k) || seen.has(k); seen.add(k); return dup })
  }

  // pendências: relê para saber a mídia e para esquecer as apagadas na origem
  // quiz já recusado e ainda sem resposta na origem: não adianta pedir de novo ao Telegram
  const gone = new Set(), locked = new Set(), old = rec.pend.flat()
  for (let i = 0; i < old.length; i += 100) {
    const ids = old.slice(i, i + 100), found = await tg.getMessages(from, ids)
    ids.forEach((id, n) => {
      const raw = found[n]?.raw
      if (!raw || raw._ === 'messageEmpty') gone.add(id)
      else if (!how.textOnly && mediaKey(raw)) media.set(id, mediaKey(raw))
      else if (!how.textOnly && unanswered(raw)) locked.add(id)
    })
  }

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
    h[key] = r
    save(store, h)
  }
  const floods = []
  let lastSend = 0
  const counts = {}
  for (const m of msgs) counts[kinds.get(m.id)] = (counts[kinds.get(m.id)] ?? 0) + 1
  const began = now(), dur = () => Math.round((now() - began) / 1000)
  logEvent(store, { e: 'inicio', v: BUILD, modo: method, total, lidas: msgs.length, pendentes: rec.pend.flat().length, leitura, lvl: speedOf(store).lvl, movel: globalThis.navigator?.userAgentData?.mobile, ...counts }, now)
  // devolve os IDs que de fato saíram, ou null se foi parado
  const send = async ids => {
    // vale também entre uma cópia e a seguinte
    await pause(Number(store.getItem('next') || 0) - now())
    if (stop()) return null
    const t0 = now()
    const { sent, steps } = how.rebuild ? await rebuild({ tg, from, to, ids, how, randomId })
      : { sent: ids, steps: [() => tg.forwardMessagesById({ fromChatId: from, toChatId: to, messages: ids, ...how.params })] }
    let tries = 0
    for (let n = 0; n < steps.length;) {
      // um envio já começado vai até o fim, para não sair pela metade
      if (stop() && !n) return null
      // só avisa: repetir um envio sem resposta poderia duplicar
      const slow = setTimeout(() => logEvent(store, { e: 'lento', n: ids.length }, now) ?? log('O Telegram não responde há 30 s. Mantenha o app aberto e a tela ligada.'), 30000)
      try {
        await steps[n]()
        n++
      } catch (e) {
        const why = e.text || e.message
        // o Telegram já recebeu este mesmo pedido: não é erro
        if (why === 'RANDOM_ID_DUPLICATE') { n++; continue }
        // falha passageira do servidor: tenta de novo, cada vez mais devagar
        if ((e.code === 500 || e.code === -503) && ++tries < 5) { logEvent(store, { e: 'repetir', http: e.code, tentativa: tries }, now); await pause(3000 * 2 ** tries); continue }
        logEvent(store, { e: 'erro', tipo: kinds.get(ids[0]), cod: safeCode(why.replace(/\d+/g, 'N')), s: e.seconds ?? null, lvl: speedOf(store).lvl, n: ids.length, rec15: floods.filter(x => now() - x < 900000).length, http: e.code ?? null }, now)
        if (e.seconds && !/SLOWMODE/.test(why) || /PEER_FLOOD/.test(why)) speedReset(store, now)
        const severe = /PEER_FLOOD/.test(why) || e.seconds > 3600
        if (severe) store.setItem('quarantine', now() + DAY)
        if (severe || !e.seconds) throw e
        if (!/SLOWMODE/.test(why) && floods.push(now()) && floods.filter(t => now() - t < 900000).length >= 3) {
          store.setItem('cool:' + dest, now() + 4 * 3600000)
          throw Error('3 pausas em 15 minutos: destino suspenso por 4h')
        }
        log(`O Telegram pediu uma pausa de ${e.seconds}s…`)
        status = 'O Telegram pediu uma pausa'
        const wait = (e.seconds + 2 + Math.random() * 3) * 1000
        await (n ? sleep(wait) : pause(wait))
      } finally { clearTimeout(slow) }
    }
    const gap = lastSend ? Math.round((t0 - lastSend) / 1000) : null
    lastSend = now()
    speedUp(store, sent.length, now)
    const [lo, hi] = paceNow(store)
    logEvent(store, { e: 'envio', tipo: kinds.get(sent[0]), n: sent.length, ms: now() - t0, gap, lvl: speedOf(store).lvl, lo: Math.round(lo), hi: Math.round(hi), met: how.rebuild ? 'remontado' : 'encaminhar' }, now)
    // o intervalo conta do início do envio: o tempo da própria chamada não é esperado duas vezes.
    // Se a chamada demorou (espera automática, rede ruim, app suspenso), conta do fim.
    store.setItem('next', (now() - t0 < 3000 ? t0 : now()) + sent.length * (lo + Math.random() * (hi - lo)))
    return sent
  }
  let done = 0, refused = 0, dups = 0, quiz = 0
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
      commit(batch, true, batch.flat().filter(id => !sent.includes(id)))
      keep()
      done += sent.length
      dups += repeats.length
    } catch (e) {
      if (!ITEM_ERROR.test(e.text || e.message)) fail('Ao enviar ao destino')(e)
      if (batch.length > 1) { queue.unshift(...whole.map(u => [u])); await pause(3000); continue }
      // Sessão 91: um pedido recusado também conta no ritmo, para não disparar em rajada
      const [lo, hi] = paceNow(store)
      store.setItem('next', now() + lo + Math.random() * (hi - lo))
      if (/QUIZ_ANSWER_MISSING/.test(e.text || e.message)) quiz += batch.flat().length
      commit(batch, false)
      keep()
      refused += batch.flat().length
    }
    status = `Copiadas ${done} de ${total}`
    log(status)
    progress(total - queue.flat(2).length, total)
  }
  logEvent(store, { e: 'fim', enviadas: done, repetidas: dups, recusadas: refused, dur: dur() }, now)
  log(`Concluído. Enviadas: ${done}.` + (dups ? ` Repetidas ignoradas: ${dups}.` : '') + (refused ? ` Recusadas pelo Telegram: ${refused} (serão tentadas de novo na próxima cópia).` : '') + (quiz ? ` Quizzes (${quiz}): responda a eles na origem antes de copiar de novo.` : ''))
  return true
}
