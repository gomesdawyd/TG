import * as ritmo from './ritmo.js'
import { noteRpc, logEvent, dumpLog, DEFAULTS, keyOf, fit, seal, unseal, copy, METHODS, hkey, entries, matching, remove, merge, dump, legacyKey, adoptLegacy, groups, groupOf, addGroup, removeGroup, setGroup } from './core.js'

const $ = id => document.getElementById(id)
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n }
const log = t => { $('log').textContent = t; $('reststatus').textContent = t; drawPace() }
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
let tg, busy, stopped
const peers = new Map() // id -> { peer, name, read, write }

// nomes vêm sempre por textContent/Option: são texto de terceiros
const name = id => {
  if ($('hide').checked) return `Chat ••${String(Math.abs(id)).slice(-4)}`
  return peers.get(id)?.name ?? `Chat que você não vê mais (${id})`
}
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
  $('ask').onsubmit = e => { e.preventDefault(); $('ask').hidden = true; ok($('ans').value) }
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
  for (const [id, p] of peers) if ((side === 'from' ? p.read : p.write) && p.name.toLocaleLowerCase().includes(q)) found.push(id)
  $('list').replaceChildren(...found.slice(0, 100).map(id => el('button', { type: 'button', textContent: name(id), onclick: () => choose(id) })),
    el('p', { textContent: !found.length ? 'Nenhum chat encontrado.' : found.length > 100 ? `Mais ${found.length - 100} chats: digite para filtrar.` : '' }))
}
function openPicker(which) {
  side = which
  $('ptitle').textContent = which === 'from' ? 'De onde copiar?' : 'Para onde enviar?'
  $('q2').value = ''
  drawList()
  $('picker').showModal()
}
// como no terminal, cada caminho lembra o método usado
function choose(id) {
  $(side).value = id
  $('after').value = '' // o “pular até o nº” vale só para o par em que foi digitado
  $('picker').close()
  const [used] = matching(entries(localStorage), { from: Number($('from').value), to: Number($('to').value) })
  if (used) $('method').value = used.method
  summary()
}

function summary() {
  for (const [id, empty] of [['from', 'Tocar para escolher a origem'], ['to', 'Tocar para escolher o destino']])
    $('pick' + id).textContent = Number($(id).value) ? name(Number($(id).value)) : empty
  $('howtext').textContent = METHODS[$('method').value].label
  const from = Number($('from').value), to = Number($('to').value)
  if (!from || !to) { $('info').textContent = ''; return }
  const list = matching(entries(localStorage), { from, to })
  const same = list.find(e => e.method === $('method').value), other = list.filter(e => e !== same)
  $('info').textContent = (same ? `Já copiado assim: ${size([same])}. Só o que for novo será enviado.` : 'Ainda não copiado desta forma: todo o histórico da origem será enviado.')
    + (groupOf(localStorage, to) ? ` Grupo “${groupOf(localStorage, to).name}”: fotos e arquivos que o grupo já recebeu, do mesmo jeito, não se repetem.` : '')
    + (other.length ? ` Atenção: este par já recebeu ${size(other)} por outro método; elas podem se repetir.` : '')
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
        el('span', { textContent: `${METHODS[e.method].label}: ${size([e])}, até a nº ${e.last}` + (e.pend.length ? ` (${e.pend.flat().length} pendentes)` : '') }),
        el('button', { textContent: 'Apagar', ariaLabel: `Apagar ${METHODS[e.method].label} de ${route}`, onclick: () => erase(`o método “${METHODS[e.method].label}” de ${route}`, { from, to, method: e.method }) }))),
      el('button', { textContent: 'Usar na cópia', onclick: () => pick(from, to) }),
      el('button', { className: 'link', textContent: 'Apagar este caminho (todos os métodos)', onclick: () => erase(`o caminho ${route}`, { from, to }) }))
  }))
}

// edição de grupo: mesma trava da cópia, para não mudar o grupo no meio dela
const edit = f => run(() => exclusive(async () => { await f(); render() }))

function renderGroups() {
  const list = groups(localStorage)
  $('nogroups').hidden = list.length > 0
  $('groups').replaceChildren(...list.map(g => {
    const add = el('select', { ariaLabel: `Adicionar destino ao grupo ${g.name}` }, new Option('Adicionar destino…', ''))
    for (const [id, p] of peers) if (p.write && !g.ids.includes(id)) add.add(new Option(name(id), id))
    add.onchange = () => edit(async () => {
      const id = Number(add.value), old = groupOf(localStorage, id)
      if (old && !await dialog({ title: 'Mudar de grupo?', lines: [`${name(id)} sairá de “${old.name}” e entrará em “${g.name}”.`], yes: 'Mudar' })) return
      setGroup(localStorage, id, g.name)
      log('Grupo atualizado.')
    })
    return el('article', {},
      el('h3', { textContent: g.name }),
      ...g.ids.map(id => el('div', { className: 'row' },
        el('span', { textContent: name(id) }),
        el('button', { textContent: 'Tirar', ariaLabel: `Tirar ${name(id)} do grupo ${g.name}`, onclick: () => edit(async () => {
          if (!await dialog({ title: 'Tirar do grupo?', lines: [`${name(id)} e os outros de “${g.name}” deixam de evitar repetições entre si.`, 'O histórico não é apagado. Você pode colocá-lo de volta.'], yes: 'Tirar' })) return
          setGroup(localStorage, id, '')
          log('Grupo atualizado.')
        }) }))),
      add,
      el('button', { className: 'link', textContent: 'Excluir grupo', onclick: () => edit(async () => {
        if (!await dialog({ title: `Excluir o grupo “${g.name}”?`, lines: ['Os chats e o histórico não são apagados. Eles só deixam de evitar repetições entre si.'], yes: 'Excluir grupo', danger: true })) return
        removeGroup(localStorage, g.name)
        log('Grupo excluído.')
      }) }))
  }))
}

function tab(which) {
  for (const t of ['copy', 'groups-tab', 'history']) {
    $(t).hidden = t !== which
    $('tab-' + t).setAttribute('aria-selected', t === which)
  }
  render()
}

function pick(from, to) {
  if (busy) return
  tab('copy')
  $('from').value = from
  side = 'to'
  choose(to) // também recupera o método usado
}

// cada par é uma escolha, como no Telegram: [opção, texto se ligada, texto se desligada, ordem]
const OPTIONS = [['author', 'Mostrar remetente', 'Ocultar remetente'], ['caption', 'Mostrar legenda', 'Ocultar legenda'],
  ['preview', 'Com prévia de link', 'Sem prévia de link'], ['spoiler', 'Ocultar com spoiler', 'Sem spoiler'], ['media', 'Com fotos e arquivos', 'Somente o texto']]
let draft = { ...DEFAULTS }

function drawOptions() {
  const f = draft, from = Number($('from').value)
  $('bubble').replaceChildren(...[
    f.author && el('b', { textContent: `Encaminhada de ${from ? name(from) : 'Nome da origem'}` }),
    f.media && el('div', { className: f.spoiler ? 'photo blur' : 'photo', textContent: f.spoiler ? 'Toque para ver' : 'Foto' }),
    f.caption && el('span', { textContent: 'Texto da mensagem ' }),
    el('u', { textContent: 'exemplo.com' }),
    f.preview && el('div', { className: 'card', textContent: 'Prévia do link' }),
  ].filter(Boolean))
  $('menu').replaceChildren(...OPTIONS.map(([key, on, off]) => el('div', { className: 'group', role: 'radiogroup' },
    ...[[true, on], [false, off]].map(([value, text]) => el('button', {
      type: 'button', role: 'radio', textContent: text, ariaChecked: String(f[key] === value),
      onclick: () => { draft = fit({ ...draft, [key]: value }, key); drawOptions(); $('menu').querySelector(`[data-k="${key}${value}"]`).focus() },
    })).map((b, i) => (b.dataset.k = key + (i === 0), b)))))
  $('asnew').hidden = !METHODS[keyOf(f)].rebuild
}
$('how').onclick = () => {
  draft = { ...METHODS[$('method').value].flags }
  drawOptions()
  $('sheet').showModal()
}
$('cancelhow').onclick = () => $('sheet').close()
$('apply').onclick = () => { $('method').value = keyOf(draft); $('sheet').close(); summary() }
let randomLong

$('login').onsubmit = e => { e.preventDefault(); run(async () => {
  const pass = $('pass').value, saved = localStorage.getItem('vault')
  if (pass.length < 12) throw Error('Use uma senha com 12 ou mais caracteres')
  // um erro de digitação na criação trancaria o cofre para sempre
  if (!saved && await ask('Repita a senha do cofre', 'password', 'Esta senha protege seu login neste aparelho. Ela não pode ser recuperada.') !== pass) throw Error('As senhas não conferem')
  log('Abrindo…')
  const v = saved ? await unseal(pass, saved) : { apiId: Number(await ask('API ID', 'text', 'Entre em my.telegram.org com seu telefone, abra “API development tools” e copie o número api_id.')), apiHash: (await ask('API Hash', 'password', 'Na mesma página, copie o código api_hash.')).trim() }
  const { TelegramClient } = await import('@mtcute/web'), { MemoryStorage, networkMiddlewares } = await import('@mtcute/core')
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
  for await (const d of tg.iterDialogs({ archived: 'keep' })) {
    const p = d.peer ?? d.chat, raw = p.raw ?? {}
    if (raw.deactivated || raw.left || /Forbidden$/.test(raw._)) continue
    const admin = raw.creator || raw.adminRights
    const write = !raw.deleted && (raw.broadcast ? !!(raw.creator || raw.adminRights?.postMessages)
      : !!(admin || !(raw.bannedRights?.sendMessages || raw.defaultBannedRights?.sendMessages)))
    // guarda o endereço completo agora: o cache pode trocá-lo por uma cópia "min", recusada pelo Telegram
    peers.set(p.id, { peer: p.inputPeer, name: raw.self ? 'Mensagens salvas' : p.displayName, read: !raw.noforwards, write })
  }
  await navigator.storage?.persist?.().catch(() => {})
  $('login').hidden = true; $('app').hidden = false
  tab('copy'); log('Conectado.')
  const job = JSON.parse(localStorage.getItem('job') || 'null')
  if (job && peers.has(job.from) && peers.has(job.to)) {
    $('from').value = job.from; $('to').value = job.to; $('method').value = job.method
    summary(); log('Há uma cópia interrompida, já selecionada. Toque em “Revisar e copiar”.')
  }
}) }

$('go').onclick = () => run(() => exclusive(async () => {
  const from = Number($('from').value), to = Number($('to').value), method = $('method').value
  if (!from || !to) throw Error('Escolha a origem e o destino')
  if (from === to) throw Error('Origem e destino são iguais')
  if (!peers.has(from) || !peers.has(to)) throw Error('Você não tem mais acesso a um desses chats. Escolha outro.')
  const startAfter = Number($('after').value || 0)
  if (!Number.isSafeInteger(startAfter) || startAfter < 0) throw Error('O número da mensagem é inválido')
  await adoptLegacy(localStorage, from, to)
  render()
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
  try {
    const finished = await copy({
      tg, from: peers.get(from).peer, to: peers.get(to).peer, method, key: hkey(from, to, method),
      store: localStorage, startAfter, randomId: () => randomLong(), stop: () => stopped, sleep, log,
      progress: (done, total) => { $('bar').hidden = false; $('bar').max = total; $('bar').value = done },
      confirm: async ({ fresh, pending, minutes }) => await dialog({
        title: 'Enviar agora?',
        lines: [`De: ${name(from)}`, `Para: ${name(to)}`, `Como: ${METHODS[method].label}`,
          `${plural(fresh, 'mensagem nova', 'mensagens novas')}` + (pending ? ` e ${plural(pending, 'pendente', 'pendentes')}` : ''),
          ...(startAfter ? [`Pulando as mensagens até a nº ${startAfter}`] : []),
          `Tempo estimado: cerca de ${ritmo.duration(minutes)}. A velocidade se ajusta sozinha. Deixe o app aberto na tela.`],
        yes: 'Enviar',
      }) && (localStorage.setItem('job', JSON.stringify({ from, to, method })), log('Enviando…'), $('dim').hidden = false, true),
    })
    if (finished) { localStorage.removeItem('job'); $('after').value = '' }
  } finally {
    document.removeEventListener('visibilitychange', wake)
    for (const [target, type] of marks) target.removeEventListener(type, mark)
    await awake?.release()
    $('form').disabled = false; $('stop').hidden = true
    $('dim').hidden = true; $('rest').hidden = true
    render()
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
$('hide').onchange = render
$('tab-copy').onclick = () => tab('copy')
$('tab-history').onclick = () => tab('history')
$('tab-groups-tab').onclick = () => tab('groups-tab')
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
$('clearlog').onclick = () => { if (confirm('Apagar o registro de envio deste aparelho? O histórico de cópias não é afetado.')) { localStorage.removeItem('ratelog'); log('Registro de envio apagado.') } }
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
  await tg?.call({ _: 'auth.logOut' }).catch(() => {})
  localStorage.removeItem('vault'); location.reload()
})
addEventListener('beforeunload', e => { if (!$('stop').hidden) e.preventDefault() })
