import * as ritmo from './ritmo.js'
import { logging, pruneLog, eraseAll, noteRpc, logEvent, dumpLog, DEFAULTS, keyOf, fit, seal, unseal, copy, METHODS, hkey, entries, matching, remove, merge, dump, legacyKey, adoptLegacy, groups, groupOf, addGroup, removeGroup, setGroup, FILTERS, splitMethod, joinMethod, methodLabel, remembered, parseLink, BACKUP_NAME } from './core.js'

const $ = id => document.getElementById(id)
if (self !== top) { document.body.textContent = 'Abra o TG Copy diretamente, fora de outra página.'; throw Error('frame') }
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n }
// a contagem regressiva muda a cada segundo: o leitor de tela não deve repeti-la
const log = t => { $('log').ariaLive = t.includes('próximo envio em') ? 'off' : 'polite'; $('log').textContent = t; $('reststatus').textContent = t; drawPace() }
const MODES = {
  subindo: 'Acelerando aos poucos, enquanto o Telegram não reclamar.',
  teto: 'No máximo seguro que o app aprendeu.',
  recuperando: 'Indo com calma: o Telegram pediu uma pausa há pouco.',
  poupando: 'Desacelerando para não estourar o limite desta hora.',
  cheio: 'Limite desta hora atingido. A cópia continua sozinha.',
}
// cartão “Velocidade automática”
function drawPace() {
  if ($('app').hidden) return
  const s = ritmo.status(localStorage)
  $('rnum').textContent = s.rate
  $('rsit').textContent = MODES[s.mode]
  $('ruse').max = s.cap
  $('ruse').value = Math.min(s.used, s.cap)
  $('rtext').textContent = `Nesta hora: ${s.used.toLocaleString('pt-BR')} de ${s.cap.toLocaleString('pt-BR')} envios (um lote ou álbum conta como um). Máximo atual: ${s.top} mensagens por minuto.` + (s.hits ? ` Pausas com que o app já aprendeu: ${s.hits}.` : '')
}
const sleep = ms => new Promise(r => setTimeout(r, ms))
let tg, busy, stopped, InputMedia, SearchFilters
const peers = new Map() // id -> { peer, name, read, write, username }
let froms = [] // origens escolhidas, na ordem em que serão copiadas
let folders = [] // pastas do Telegram: { title, ids }
// o que a pessoa mudou nesta tela vale para todas; o resto segue o último jeito de cada caminho
let setMethod = false, setFilter = false

// nomes vêm sempre por textContent/Option: são texto de terceiros
const name = id => {
  if ($('hide').checked) return `Chat ••${String(Math.abs(id)).slice(-4)}`
  return peers.get(id)?.name ?? `Chat que você não vê mais (${id})`
}
// nomes de grupo também podem revelar algo
const gname = n => $('hide').checked ? `Grupo ${groups(localStorage).findIndex(g => g.name === n) + 1}` : n
const plural = (n, one, many) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`
// quantas mensagens um conjunto de registros guarda
const size = list => {
  const n = list.reduce((s, e) => s + e.count, 0), old = list.some(e => e.old)
  return plural(n, 'mensagem', 'mensagens') + (old ? ' + cópias antigas sem contagem' : '')
}

// erros comuns do primeiro acesso, em português
const ERRORS = {
  API_ID_INVALID: 'API ID ou API Hash incorretos', PHONE_NUMBER_INVALID: 'Telefone inválido: use +55, DDD e número',
  PHONE_CODE_INVALID: 'Código incorreto', PHONE_CODE_EXPIRED: 'O código venceu: tente de novo',
  PASSWORD_HASH_INVALID: 'Senha de duas etapas incorreta', 'FLOOD_WAIT_%d': 'O Telegram pediu para esperar',
}
async function run(f) {
  if (busy) return log('Aguarde: há uma operação em andamento.')
  busy = true
  try { await f() } catch (e) { log('Erro: ' + (ERRORS[e.text] ?? e.message) + (ERRORS[e.text] && e.seconds ? ` (${e.seconds}s)` : '')) } finally { busy = false }
}
// uma cópia ou edição por vez, mesmo com várias abas abertas
const exclusive = f => navigator.locks.request('tg-copy', { ifAvailable: true }, free => {
  if (!free) throw Error('Há uma operação em andamento em outra aba')
  return f()
})

const ask = (label, type = 'text', help = '') => new Promise(ok => {
  $('help').textContent = help; log('')
  $('q').textContent = label; $('ans').type = type; $('ans').value = ''; $('ask').hidden = false; $('ans').focus()
  $('ask').onsubmit = e => { e.preventDefault(); $('ask').hidden = true; const v = $('ans').value; $('ans').value = ''; ok(v) }
})

// janela de confirmação; com "word", só libera o botão depois de digitada
function dialog({ title, lines, yes, word, danger }) {
  return new Promise(done => {
    $('dtitle').textContent = title
    $('dbody').replaceChildren(...lines.map(t => el('p', { textContent: t })))
    $('dyes').textContent = yes
    $('dyes').className = danger ? 'danger' : 'primary'
    $('dwordbox').hidden = !word
    $('dword').value = ''
    $('dyes').disabled = !!word
    $('dword').oninput = () => { $('dyes').disabled = $('dword').value.trim().toUpperCase() !== word }
    $('dyes').onclick = () => $('dlg').close('yes')
    $('dno').onclick = () => $('dlg').close('no')
    $('dlg').returnValue = 'no'
    $('dlg').onclose = () => done($('dlg').returnValue === 'yes')
    $('dlg').showModal()
  })
}

// exclusão: duas confirmações, a segunda digitada
const erase = (what, select) => run(() => exclusive(async () => {
  const list = matching(entries(localStorage), select)
  if (!list.length) return log('Não há nada registrado para apagar.')
  const loss = `Serão perdidos do histórico: ${size(list)}, em ${plural(list.length, 'registro', 'registros')}.`
  const first = await dialog({ title: `Apagar ${what}?`, lines: [loss, 'As mensagens continuam no Telegram. Mas o TG Copy vai esquecer que já as enviou e pode enviá-las de novo, repetidas.'], yes: 'Continuar', danger: true })
  const second = first && await dialog({ title: 'Última confirmação', lines: [loss, 'Não é possível desfazer.'], yes: 'Apagar de vez', word: 'APAGAR', danger: true })
  if (!second) return log('Nada foi apagado.')
  remove(localStorage, list.map(e => e.key))
  if (select.chat !== undefined)
    for (const id of peers.keys()) for (const [a, b] of [[id, select.chat], [select.chat, id]]) localStorage.removeItem(await legacyKey(a, b))
  render()
  log('Histórico apagado.')
}))

// escolha de chat: um toque abre a lista com busca; desenha no máximo 100 por vez
let side
function drawList() {
  const q = $('q2').value.toLocaleLowerCase(), found = []
  for (const [id, p] of peers) if ((side === 'from' ? p.read : p.write) && name(id).toLocaleLowerCase().includes(q)) found.push(id)
  const multi = side === 'from', link = multi && parseLink($('q2').value)
  // as já escolhidas aparecem primeiro, para conferir e desmarcar
  if (multi) found.sort((a, b) => froms.includes(b) - froms.includes(a))
  if (link) {
    const go = fromLink(link)
    $('list').replaceChildren(go ?? el('p', { textContent: 'O link é de um chat que não está na sua lista ou não permite copiar.' }))
  } else $('list').replaceChildren(...found.slice(0, 100).map(id => el('button', { type: 'button', textContent: name(id), ariaPressed: multi ? String(froms.includes(id)) : null, onclick: () => choose(id) })),
    el('p', { textContent: !found.length ? 'Nenhum chat encontrado.' : found.length > 100 ? `Mais ${found.length - 100} chats: digite para filtrar.` : '' }))
  $('pclose').textContent = multi ? `Concluir (${froms.length})` : 'Fechar'
  // pastas do Telegram: um toque marca ou desmarca os chats dela
  $('folders').replaceChildren(...(multi && !link ? folders : []).map((f, i) => {
    const ids = f.ids.filter(id => peers.get(id)?.read && id !== Number($('to').value))
    const all = ids.length && ids.every(id => froms.includes(id))
    return el('button', { type: 'button', textContent: `${all ? '✓ ' : ''}${$('hide').checked ? `Pasta ${i + 1}` : f.title} (${ids.length})`, disabled: !ids.length, onclick: () => {
      froms = all ? froms.filter(id => !ids.includes(id)) : [...new Set([...froms, ...ids])]
      recall(); drawList(); summary()
    } })
  }))
}
function openPicker(which) {
  side = which
  $('ptitle').textContent = which === 'from' ? 'De onde copiar? (marque uma ou várias)' : 'Para onde enviar?'
  $('q2').placeholder = which === 'from' ? 'Nome ou link de mensagem' : 'Buscar pelo nome'
  $('folders').replaceChildren()
  $('q2').value = ''
  drawList()
  $('picker').showModal()
}
const checked = () => Object.keys(FILTERS).filter(k => $('kind-' + k).checked)
// como cada origem será enviada
function methodFor(from, list = entries(localStorage)) {
  const last = remembered(list, from, Number($('to').value)), old = last ? splitMethod(last) : null
  const base = setMethod || !old ? $('method').value : old.base
  return joinMethod(base, setFilter || !old ? checked() : old.only)
}
// com uma origem só, a tela mostra o jeito lembrado dela; nada escondido
function recall() {
  setMethod = setFilter = false
  const last = froms.length === 1 && remembered(entries(localStorage), froms[0], Number($('to').value))
  if (!last) return
  const { base, only } = splitMethod(last)
  $('method').value = base
  for (const k of Object.keys(FILTERS)) $('kind-' + k).checked = only.includes(k)
}
function choose(id) {
  $('after').value = '' // o “pular até o nº” vale só para o par em que foi digitado
  if (side === 'from') {
    froms = froms.includes(id) ? froms.filter(x => x !== id) : [...froms, id]
    drawList()
  } else {
    $('to').value = id
    $('picker').close()
  }
  recall()
  summary()
}
// link de mensagem copiado no Telegram: vira a origem, a partir daquela mensagem
function fromLink(link) {
  const id = link.id ?? [...peers].find(([, p]) => p.username === link.username)?.[0]
  if (!peers.get(id)?.read) return null
  return el('button', { type: 'button', textContent: `Copiar “${name(id)}” a partir desta mensagem`, onclick: () => {
    froms = [id]; recall(); $('after').value = link.msg - 1; $('picker').close(); summary()
  } })
}

function summary() {
  const to = Number($('to').value)
  $('pickfrom').textContent = !froms.length ? 'Escolher a origem' : froms.length === 1 ? name(froms[0]) : `${froms.length} origens escolhidas`
  $('pickto').textContent = to ? name(to) : 'Escolher o destino'
  // o histórico é lido uma vez só, mesmo com muitas origens
  const all = entries(localStorage), how = new Map(froms.map(id => [id, methodFor(id, all)]))
  $('chosen').replaceChildren(...froms.length > 1 ? froms.map(id => el('div', { className: 'row' },
    el('span', { textContent: name(id) + (to ? ` · ${methodLabel(how.get(id))}` : '') }),
    el('button', { type: 'button', textContent: 'Tirar', ariaLabel: `Tirar ${name(id)}`, onclick: () => { froms = froms.filter(x => x !== id); recall(); summary() } }))) : [])
  $('afterbox').hidden = froms.length > 1
  const methods = new Set(to ? froms.map(id => splitMethod(how.get(id)).base) : [])
  $('howtext').textContent = methods.size > 1 ? 'Cada origem como da última vez (toque para igualar)' : METHODS[[...methods][0] ?? $('method').value].label
  if (!froms.length || !to) { $('info').textContent = ''; return }
  let fresh = 0, mixed = 0, had = []
  for (const from of froms) {
    const list = matching(all, { from, to }), same = list.find(e => e.method === how.get(from))
    if (same) had.push(same); else fresh++
    if (list.some(e => e !== same && splitMethod(e.method).base !== splitMethod(how.get(from)).base)) mixed++
  }
  $('info').textContent = (had.length ? `Já copiado assim: ${size(had)}. Só o que for novo será enviado.` : '')
    + (fresh ? ` ${froms.length > 1 ? plural(fresh, 'origem ainda não copiada', 'origens ainda não copiadas') + ' desta forma' : 'Ainda não copiado desta forma'}: todo o histórico será enviado.` : '')
    + (groupOf(localStorage, to) ? ` Grupo “${gname(groupOf(localStorage, to).name)}”: fotos e arquivos que o grupo já recebeu, do mesmo jeito, não se repetem.` : '')
    + (mixed ? ' Atenção: há mensagens já enviadas por outro método; elas podem se repetir.' : '')
}

function render() {
  summary()
  drawPace()
  renderGroups()
  const all = entries(localStorage)
  const chats = [...new Set(all.flatMap(e => [e.from, e.to]))]
  const chosen = $('hchat').value
  $('hchat').replaceChildren(...chats.map(id => new Option(name(id), id)))
  if (chats.includes(Number(chosen))) $('hchat').value = chosen
  $('empty').hidden = all.length > 0
  $('hchatbox').hidden = !all.length
  const routes = new Map()
  for (const e of all) routes.set(`${e.from}>${e.to}`, [...routes.get(`${e.from}>${e.to}`) ?? [], e])
  $('routes').replaceChildren(...[...routes.values()].map(list => {
    const { from, to } = list[0]
    const route = `${name(from)} → ${name(to)}`
    return el('article', {},
      el('h3', { textContent: route }),
      el('small', { textContent: size(list) }),
      ...list.map(e => el('div', { className: 'row' },
        el('span', { textContent: `${methodLabel(e.method)}: ${size([e])}, até a nº ${e.last}` + (e.pend.length ? ` (${e.pend.flat().length} pendentes)` : '') }),
        el('button', { textContent: 'Apagar', ariaLabel: `Apagar ${methodLabel(e.method)} de ${route}`, onclick: () => erase(`o método “${methodLabel(e.method)}” de ${route}`, { from, to, method: e.method }) }))),
      el('button', { textContent: 'Usar na cópia', onclick: () => pick([from], to) }),
      el('button', { className: 'link', textContent: 'Apagar este caminho (todos os métodos)', onclick: () => erase(`o caminho ${route}`, { from, to }) }))
  }))
  // um toque para buscar as novidades de tudo o que alimenta um destino
  const dests = new Map()
  for (const e of all) if (peers.get(e.to)?.write && peers.get(e.from)?.read && e.from !== e.to) dests.set(e.to, new Set([...dests.get(e.to) ?? [], e.from]))
  $('routes').prepend(...[...dests].map(([to, set]) => el('button', { className: 'primary', textContent: `Copiar novidades para ${name(to)} (${plural(set.size, 'origem', 'origens')})`, onclick: () => pick([...set], to) })))
}

// edição de grupo: mesma trava da cópia, para não mudar o grupo no meio dela
const edit = f => run(() => exclusive(async () => { await f(); render() }))

function renderGroups() {
  const list = groups(localStorage)
  $('nogroups').hidden = list.length > 0
  $('groups').replaceChildren(...list.map(g => {
    const add = el('select', { ariaLabel: `Adicionar destino ao grupo ${gname(g.name)}` }, new Option('Adicionar destino…', ''))
    for (const [id, p] of peers) if (p.write && !g.ids.includes(id)) add.add(new Option(name(id), id))
    add.onchange = () => edit(async () => {
      const id = Number(add.value), old = groupOf(localStorage, id)
      if (old && !await dialog({ title: 'Mudar de grupo?', lines: [`${name(id)} sairá de “${gname(old.name)}” e entrará em “${gname(g.name)}”.`], yes: 'Mudar' })) return
      setGroup(localStorage, id, g.name)
      log('Grupo atualizado.')
    })
    return el('article', {},
      el('h3', { textContent: gname(g.name) }),
      ...g.ids.map(id => el('div', { className: 'row' },
        el('span', { textContent: name(id) }),
        el('button', { textContent: 'Tirar', ariaLabel: `Tirar ${name(id)} do grupo ${gname(g.name)}`, onclick: () => edit(async () => {
          if (!await dialog({ title: 'Tirar do grupo?', lines: [`${name(id)} e os outros de “${gname(g.name)}” deixam de evitar repetições entre si.`, 'O histórico não é apagado. Você pode colocá-lo de volta.'], yes: 'Tirar' })) return
          setGroup(localStorage, id, '')
          log('Grupo atualizado.')
        }) }))),
      add,
      el('button', { className: 'link', textContent: 'Excluir grupo', onclick: () => edit(async () => {
        if (!await dialog({ title: `Excluir o grupo “${gname(g.name)}”?`, lines: ['Os chats e o histórico não são apagados. Eles só deixam de evitar repetições entre si.'], yes: 'Excluir grupo', danger: true })) return
        removeGroup(localStorage, g.name)
        log('Grupo excluído.')
      }) }))
  }))
}

function tab(which) {
  for (const t of ['copy', 'groups-tab', 'history']) {
    $(t).hidden = t !== which
    $('tab-' + t).setAttribute('aria-selected', t === which)
    $('tab-' + t).tabIndex = t === which ? 0 : -1
  }
  render()
}

function pick(list, to) {
  if (busy) return
  froms = list; $('to').value = to; $('after').value = ''; $('since').value = ''
  for (const k of Object.keys(FILTERS)) $('kind-' + k).checked = false
  recall() // também recupera o jeito usado
  tab('copy')
}

// cada par é uma escolha, como no Telegram: [opção, texto se ligada, texto se desligada, ordem]
const OPTIONS = [['author', 'Mostrar remetente', 'Ocultar remetente'], ['caption', 'Mostrar legenda', 'Ocultar legenda'],
  ['preview', 'Com prévia de link', 'Sem prévia de link'], ['spoiler', 'Ocultar com spoiler', 'Sem spoiler'], ['media', 'Com fotos e arquivos', 'Somente o texto']]
let draft = { ...DEFAULTS }

function drawOptions() {
  const f = draft, from = froms[0]
  $('bubble').replaceChildren(...[
    f.author && el('b', { textContent: `Encaminhada de ${from ? name(from) : 'Nome da origem'}` }),
    f.media && el('div', { className: f.spoiler ? 'photo blur' : 'photo', textContent: f.spoiler ? 'Toque para ver' : 'Foto' }),
    f.caption && el('span', { textContent: 'Texto da mensagem ' }),
    el('u', { textContent: 'exemplo.com' }),
    f.preview && el('div', { className: 'card', textContent: 'Prévia do link' }),
  ].filter(Boolean))
  $('menu').replaceChildren(...OPTIONS.map(([key, on, off]) => el('div', { className: 'group', role: 'radiogroup', ariaLabel: `${on} ou ${off}` },
    ...[[true, on], [false, off]].map(([value, text]) => el('button', {
      type: 'button', role: 'radio', textContent: text, ariaChecked: String(f[key] === value),
      onclick: () => { draft = fit({ ...draft, [key]: value }, key); drawOptions(); $('menu').querySelector(`[data-k="${key}${value}"]`).focus() },
    })).map((b, i) => (b.dataset.k = key + (i === 0), b)))))
  $('asnew').hidden = !METHODS[keyOf(f)].rebuild
}
$('how').onclick = () => {
  draft = { ...METHODS[froms.length && Number($('to').value) ? splitMethod(methodFor(froms[0])).base : $('method').value].flags }
  drawOptions()
  $('sheet').showModal()
}
$('cancelhow').onclick = () => $('sheet').close()
$('apply').onclick = () => { $('method').value = keyOf(draft); setMethod = true; $('sheet').close(); summary() }
let randomLong

$('login').onsubmit = e => { e.preventDefault(); run(async () => {
  const pass = $('pass').value, saved = localStorage.getItem('vault')
  if (pass.length < 12) throw Error('Use uma senha com 12 ou mais caracteres')
  // um erro de digitação na criação trancaria o cofre para sempre
  if (!saved && await ask('Repita a senha do cofre', 'password', 'Esta senha protege seu login neste aparelho. Ela não pode ser recuperada.') !== pass) throw Error('As senhas não conferem')
  log('Abrindo…')
  const v = saved ? await unseal(pass, saved) : { apiId: Number(await ask('API ID', 'text', 'Entre em my.telegram.org com seu telefone, abra “API development tools” e copie o número api_id.')), apiHash: (await ask('API Hash', 'password', 'Na mesma página, copie o código api_hash.')).trim() }
  if (!Number.isSafeInteger(v.apiId) || v.apiId <= 0) throw Error('O API ID é um número: confira em my.telegram.org')
  if (!/^[0-9a-f]{32}$/i.test(v.apiHash)) throw Error('O API Hash tem 32 letras e números: confira em my.telegram.org')
  const { TelegramClient } = await import('@mtcute/web'), core = await import('@mtcute/core'), { MemoryStorage, networkMiddlewares, Dialog, getMarkedPeerId } = core
  ;({ InputMedia, SearchFilters } = core)
  ;({ randomLong } = await import('@mtcute/core/utils.js'))
  await tg?.destroy?.()?.catch(() => {}) // sobra de uma tentativa anterior
  // fica depois das camadas padrão para ver cada resposta antes da espera automática; não altera nada
  const watch = async (ctx, next) => {
    const res = await next(ctx)
    noteRpc(localStorage, ctx.request._, res?.errorMessage)
    return res
  }
  tg = new TelegramClient({ apiId: v.apiId, apiHash: v.apiHash, storage: new MemoryStorage(), network: { middlewares: [...networkMiddlewares.basic(), watch] } })
  await tg.start({ session: v.session, phone: () => ask('Telefone (+55…)', 'tel', 'Com o código do país e o DDD.'), code: () => ask('Código recebido', 'text', 'O Telegram envia o código no próprio aplicativo ou por SMS.'), password: () => ask('Senha de duas etapas', 'password') })
  v.session = await tg.exportSession()
  localStorage.setItem('vault', await seal(pass, v))
  $('pass').value = ''
  log('Carregando seus chats…')
  peers.clear()
  const dialogs = []
  let self
  for await (const d of tg.iterDialogs({ archived: 'keep' })) {
    dialogs.push(d)
    const p = d.peer ?? d.chat, raw = p.raw ?? {}
    if (raw.self) self = p.id
    if (raw.deactivated || raw.left || /Forbidden$/.test(raw._)) continue
    const admin = raw.creator || raw.adminRights
    const write = !raw.deleted && (raw.broadcast ? !!(raw.creator || raw.adminRights?.postMessages)
      : !!(admin || !(raw.bannedRights?.sendMessages || raw.defaultBannedRights?.sendMessages)))
    // guarda o endereço completo agora: o cache pode trocá-lo por uma cópia "min", recusada pelo Telegram
    peers.set(p.id, { peer: p.inputPeer, name: raw.self ? 'Mensagens salvas' : p.displayName, read: !raw.noforwards, write, username: p.username?.toLowerCase() })
  }
  folders = await loadFolders(Dialog, getMarkedPeerId, dialogs, self).catch(() => []) // sem pastas, o resto funciona
  await navigator.storage?.persist?.().catch(() => {})
  $('login').hidden = true; $('app').hidden = false
  tab('copy'); log('Conectado.')
  const job = JSON.parse(localStorage.getItem('job') || 'null'), was = job?.froms ?? (job?.from ? [job.from] : [])
  if (was.length && was.every(id => peers.has(id)) && peers.has(job.to)) {
    froms = was; $('to').value = job.to; $('method').value = job.method
    for (const k of Object.keys(FILTERS)) $('kind-' + k).checked = !!job.only?.includes(k)
    $('since').value = job.since ?? ''
    // várias origens: cada caminho já lembra o seu jeito; uma só: o da tela interrompida
    setMethod = setFilter = was.length === 1
    summary(); log('Há uma cópia interrompida, já selecionada. Toque em “Revisar e copiar”.')
  }
}) }

// pastas do Telegram, resolvidas com a lista de chats já carregada (sem pedidos extras por pasta)
async function loadFolders(Dialog, markedId, dialogs, self) {
  const res = await tg.getFolders()
  return res.filters.filter(f => f._ !== 'dialogFilterDefault').flatMap(f => {
    const fix = list => (list ?? []).map(p => p._ === 'inputPeerSelf' ? { _: 'inputPeerUser', userId: self } : p)
    const safe = { ...f, pinnedPeers: fix(f.pinnedPeers), includePeers: fix(f.includePeers), excludePeers: fix(f.excludePeers) }
    try {
      const match = Dialog.filterFolder(safe, false), pinned = new Set(safe.pinnedPeers.map(markedId))
      const ids = dialogs.filter(d => pinned.has(d.peer.id) || match(d)).map(d => d.peer.id)
      return [{ title: f.title?.text ?? String(f.title), ids }]
    } catch { return [] }
  })
}

// ---- cópia do histórico nas Mensagens salvas
async function cloudSave() {
  const file = InputMedia.document(new TextEncoder().encode(dump(localStorage)), { fileName: BACKUP_NAME, fileMime: 'application/json', caption: 'Histórico do TG Copy (sem textos de mensagens). Não apague se quiser restaurar.' })
  const sent = await tg.sendMedia('me', file, { silent: true })
  // troca só a cópia que este aparelho mesmo criou, e só depois de a nova chegar
  const old = Number(localStorage.getItem('cloudid') || 0)
  localStorage.setItem('cloudid', sent.id)
  if (old) await tg.deleteMessagesById('me', [old]).catch(() => {})
}
async function cloudLoad() {
  for await (const m of tg.iterSearchMessages({ chatId: 'me', filter: SearchFilters.Document, limit: 500 })) {
    // arquivo encaminhado de outra pessoa não vale
    if (m.forward || m.media?.fileName !== BACKUP_NAME) continue
    return merge(localStorage, new TextDecoder().decode(await tg.downloadAsBuffer(m.media)))
  }
  throw Error('Nenhuma cópia do histórico nas Mensagens salvas')
}

$('go').onclick = () => run(() => exclusive(async () => {
  const to = Number($('to').value), method = $('method').value
  if (!froms.length || !to) throw Error('Escolha a origem e o destino')
  if (froms.includes(to)) throw Error('O destino também está entre as origens: tire-o')
  if (!peers.has(to) || froms.some(id => !peers.has(id))) throw Error('Você não tem mais acesso a um desses chats. Escolha outro.')
  const startAfter = froms.length === 1 ? Number($('after').value || 0) : 0
  if (!Number.isSafeInteger(startAfter) || startAfter < 0) throw Error('O número da mensagem é inválido')
  const day = $('since').value, since = day ? new Date(`${day}T00:00:00`).getTime() : 0
  const only = checked(), silent = $('silent').checked
  for (const from of froms) await adoptLegacy(localStorage, from, to)
  render()
  const sources = froms.map(id => { const m = methodFor(id); return { id, from: peers.get(id).peer, method: m, key: hkey(id, to, m) } })
  const byPeer = new Map(sources.map(s => [s.from, s.id]))
  const who = from => name(byPeer.get(from))
  stopped = false
  $('form').disabled = true; $('stop').hidden = false
  // o navegador solta a trava ao trocar de aba: pede de novo ao voltar
  let awake
  const wake = async () => { if (!document.hidden) awake = await navigator.wakeLock?.request('screen').catch(() => null) }
  await wake()
  document.addEventListener('visibilitychange', wake)
  let hiddenAt = 0
  const mark = ev => {
    logEvent(localStorage, { e: ev.type === 'visibilitychange' ? (document.hidden ? 'oculto' : 'visivel') : ev.type })
    if (ev.type !== 'visibilitychange') return
    if (document.hidden) { hiddenAt = Date.now(); return }
    const min = Math.floor((Date.now() - hiddenAt) / 60000)
    if (hiddenAt && min >= 1) {
      $('away').textContent = `O app ficou ${plural(min, 'minuto', 'minutos')} fora da tela. Nesse tempo o celular costuma pausar a cópia: para ir mais rápido, deixe-o aberto e use “Escurecer a tela”.`
      $('away').hidden = false
    }
  }
  const marks = [[document, 'visibilitychange'], [window, 'offline'], [window, 'online']]
  for (const [target, type] of marks) target.addEventListener(type, mark)
  $('bar').hidden = true
  $('away').hidden = true
  let began = false
  try {
    const finished = await copy({
      tg, to: peers.get(to).peer, sources, store: localStorage, startAfter, since, silent, randomId: () => randomLong(), stop: () => stopped, sleep, log,
      progress: (done, total) => { $('bar').hidden = false; $('bar').max = total; $('bar').value = done },
      confirm: async ({ fresh, pending, minutes, per, failed, protected: locked }) => await dialog({
        title: 'Enviar agora?',
        lines: [`Para: ${name(to)}`,
          ...per.slice(0, 8).map(p => `${who(p.from)}: ${plural(p.fresh, 'nova', 'novas')}` + (p.pending ? ` e ${plural(p.pending, 'pendente', 'pendentes')}` : '') + ` · ${methodLabel(p.method)}`),
          ...(per.length > 8 ? [`… e mais ${per.length - 8} origens`] : []),
          `Total: ${plural(fresh, 'mensagem nova', 'mensagens novas')}` + (pending ? ` e ${plural(pending, 'pendente', 'pendentes')}` : ''),
          ...(failed.length ? [`Não foi possível ler (ficam de fora): ${failed.map(who).join(', ')}`] : []),
          ...(locked ? [`${plural(locked, 'mensagem protegida ou temporária fica', 'mensagens protegidas ou temporárias ficam')} de fora`] : []),
          ...(startAfter ? [`Pulando as mensagens até a nº ${startAfter}`] : []),
          ...(since ? [`Só a partir de ${day.split('-').reverse().join('/')}. As anteriores não serão enviadas nas próximas cópias deste caminho.`] : []),
          ...(silent ? ['Envio sem som'] : []),
          `Tempo estimado: cerca de ${ritmo.duration(minutes)}. A velocidade se ajusta sozinha. Deixe o app aberto na tela.`],
        yes: 'Enviar',
      }) && (began = true, localStorage.setItem('job', JSON.stringify({ froms, to, method, only, since: day })), log('Enviando…'), $('dim').hidden = false, true),
    })
    if (finished) { localStorage.removeItem('job'); $('after').value = ''; navigator.vibrate?.(200) }
  } finally {
    document.removeEventListener('visibilitychange', wake)
    for (const [target, type] of marks) target.removeEventListener(type, mark)
    await awake?.release()
    $('form').disabled = false; $('stop').hidden = true
    $('dim').hidden = true; $('rest').hidden = true
    render()
    if (began && $('cloudauto').checked) {
      const done = $('log').textContent
      await cloudSave().then(() => log(`${done} Histórico guardado nas Mensagens salvas.`), () => log(`${done} Não foi possível guardar o histórico nas Mensagens salvas.`))
    }
  }
}))
$('stop').onclick = () => { stopped = true; log('Parando…') }
// tela preta: poupa bateria sem deixar o celular bloquear (a trava de tela continua ativa)
$('dim').onclick = () => { $('rest').hidden = false; $('rest').focus() }
$('rest').onclick = () => { $('rest').hidden = true; $('dim').focus() }
$('pickfrom').onclick = () => openPicker('from')
$('pickto').onclick = () => openPicker('to')
$('q2').oninput = drawList
$('pclose').onclick = () => $('picker').close()
$('kinds').replaceChildren(...Object.entries(FILTERS).map(([k, t]) => el('label', { className: 'check' },
  el('input', { type: 'checkbox', id: 'kind-' + k, onchange: () => { setFilter = true; summary() } }), t[0].toUpperCase() + t.slice(1))))
for (const id of ['silent', 'cloudauto']) {
  $(id).checked = localStorage.getItem(id) === '1'
  $(id).onchange = () => localStorage.setItem(id, $(id).checked ? '1' : '')
}
$('cloudsave').onclick = () => run(() => exclusive(async () => { log('Guardando…'); await cloudSave(); log('Histórico guardado nas suas Mensagens salvas.') }))
$('cloudload').onclick = () => run(() => exclusive(async () => {
  log('Procurando nas Mensagens salvas…')
  const n = await cloudLoad()
  recall(); render()
  log(`Histórico restaurado: ${plural(n, 'registro', 'registros')}.`)
}))
// ocultar é livre e fica gravado; voltar a mostrar exige a senha do cofre
const setHide = on => { $('hide').checked = on; localStorage.setItem('hide', on ? '1' : ''); render() }
$('hide').checked = localStorage.getItem('hide') === '1'
let misses = 0
$('hide').onchange = () => {
  if ($('hide').checked) return setHide(true)
  $('hide').checked = true
  const wait = Number(localStorage.getItem('hidewait') || 0) - Date.now()
  if (wait > 0) return log(`Muitas senhas erradas. Tente em ${Math.ceil(wait / 60000)} min.`)
  $('upass').value = ''; $('uerr').textContent = ''; $('unhide').showModal()
}
$('uform').onsubmit = async e => {
  e.preventDefault()
  $('uok').disabled = true
  try {
    await unseal($('upass').value, localStorage.getItem('vault'))
    if ($('unhide').open) { misses = 0; $('unhide').close(); setHide(false) }
  } catch {
    $('uerr').textContent = 'Senha incorreta'
    if (++misses >= 3) { misses = 0; localStorage.setItem('hidewait', Date.now() + 300000); $('unhide').close(); log('Muitas senhas erradas. Tente em 5 min.') }
  }
  $('uok').disabled = false; $('upass').value = ''
}
$('ucancel').onclick = () => $('unhide').close()
// outra aba aberta acompanha
addEventListener('storage', e => { if (e.key === 'hide' && !$('app').hidden) { $('hide').checked = e.newValue === '1'; $('picker').close(); $('dlg').close('no'); $('sheet').close(); render() } })
$('tab-copy').onclick = () => tab('copy')
$('tab-history').onclick = () => tab('history')
$('tab-groups-tab').onclick = () => tab('groups-tab')
// setas do teclado trocam de aba
document.querySelector('[role=tablist]').onkeydown = e => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
  if (!step) return
  const tabs = [...e.currentTarget.children], next = tabs[(tabs.indexOf(e.target) + step + tabs.length) % tabs.length]
  e.preventDefault(); next.click(); next.focus()
}
$('newgroup').onsubmit = e => { e.preventDefault(); edit(() => { addGroup(localStorage, $('gname').value); $('gname').value = ''; log('Grupo criado.') }) }
$('erasechat').onclick = () => { const chat = Number($('hchat').value); erase(`${name(chat)} de todo o histórico`, { chat }) }

$('export').onclick = () => {
  const a = el('a', { href: URL.createObjectURL(new Blob([dump(localStorage)], { type: 'application/json' })), download: 'tgcopy-historico.json' })
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}
$('exportlog').onclick = () => {
  const a = el('a', { href: URL.createObjectURL(new Blob([dumpLog(localStorage)], { type: 'application/json' })), download: 'tgcopy-registro-envio.json' })
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}
$('clearlog').onclick = () => run(async () => {
  if (!await dialog({ title: 'Apagar o registro de envio?', lines: ['O histórico de cópias não é afetado.'], yes: 'Apagar', danger: true })) return
  localStorage.removeItem('ratelog'); log('Registro de envio apagado.')
})
ritmo.state(localStorage) // aprende com um registro antigo antes de ele vencer
pruneLog(localStorage)
$('logon').checked = logging(localStorage)
$('logon').onchange = () => {
  localStorage.setItem('logon', $('logon').checked ? '1' : '')
  log($('logon').checked ? 'Registro de envio ligado.' : 'Registro de envio desligado. O que já foi gravado continua até vencer ou ser apagado.')
}
// apagar tudo: serve para aparelho emprestado e para quem esqueceu a senha
const eraseDevice = () => run(() => exclusive(async () => {
  if (!await dialog({ title: 'Apagar todos os dados deste aparelho?', lines: ['Apaga login, histórico, grupos, registro e preferências. Sem o histórico, uma nova cópia pode repetir mensagens.', 'Nada é apagado no Telegram, inclusive a cópia do histórico nas Mensagens salvas. Encerre também a sessão em Telegram → Configurações → Dispositivos.'], yes: 'Apagar tudo', word: 'APAGAR', danger: true })) return
  await tg?.call({ _: 'auth.logOut' }).catch(() => {})
  eraseAll(localStorage); location.reload()
}))
$('eraseall').onclick = eraseDevice
$('forgot').onclick = eraseDevice
$('import').onchange = () => run(() => exclusive(async () => {
  const file = $('import').files[0]
  $('import').value = ''
  const n = merge(localStorage, await file.text())
  render()
  log(`Histórico importado: ${plural(n, 'registro', 'registros')}.`)
}))

$('lock').onclick = () => location.reload()
$('wipe').onclick = () => run(async () => {
  if (!await dialog({ title: 'Sair deste aparelho?', lines: ['Apaga o login do Telegram neste aparelho.', 'O histórico de cópias é mantido.'], yes: 'Sair', danger: true })) return
  const out = await tg?.call({ _: 'auth.logOut' }).then(() => true, () => false)
  localStorage.removeItem('vault'); localStorage.removeItem('job')
  if (!out) await dialog({ title: 'Confira no Telegram', lines: ['Não foi possível encerrar a sessão no Telegram. Encerre em Configurações → Dispositivos.'], yes: 'Entendi' })
  location.reload()
})
addEventListener('beforeunload', e => { if (!$('stop').hidden) e.preventDefault() })
