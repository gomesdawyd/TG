import { test } from 'node:test'
import * as ritmo from './ritmo.js'
import assert from 'node:assert/strict'
import { seal, unseal, batches, copy, entries, matching, remove, merge, dump, adoptLegacy, legacyKey, groups, addGroup, setGroup, DEFAULTS, keyOf, fit, METHODS, BACKUP_NAME, parseLink, mediaType, joinMethod, remembered } from './core.js'

const m = (id, t = 'message') => ({ id, raw: { _: t } })
const mem = () => { const o = {}; return { getItem: k => o[k] ?? null, setItem: (k, v) => { o[k] = String(v) }, removeItem: k => { delete o[k] } } }

test('cofre cifra e recusa senha errada', async () => {
  const s = await seal('senha-bem-longa', { a: 1 })
  assert.deepEqual(await unseal('senha-bem-longa', s), { a: 1 })
  await assert.rejects(unseal('outra-senha-longa', s), /incorreta/)
})
test('álbum não é dividido', () => {
  assert.deepEqual(batches([{ id: 1 }, { id: 2, g: 'x' }, { id: 3, g: 'x' }], 2), [[1], [2, 3]])
  assert.deepEqual(batches(Array.from({ length: 205 }, (_, i) => ({ id: i }))).map(b => b.length), [100, 100, 5])
})
test('ordem, serviço ignorado, espera sem duplicar e retomada', async () => {
  const sent = [], history = [m(3), m(2, 'messageService'), m(1)], store = mem()
  let flood = true
  const tg = {
    async *iterHistory() { yield* history },
    async forwardMessagesById({ messages }) {
      if (flood) { flood = false; throw Object.assign(Error('flood'), { seconds: 1 }) }
      sent.push(...messages)
    },
  }
  const run = () => copy({ tg, store, key: '1>2>anon', stop: () => false, sleep: async () => {} })
  await run(); history.unshift(m(4)); await run()
  assert.deepEqual(sent, [1, 3, 4])
})
test('erro definitivo não avança o ponto de retomada', async () => {
  const store = mem()
  const tg = { async *iterHistory() { yield m(1) }, async forwardMessagesById() { throw Error('CHAT_FORWARDS_RESTRICTED') } }
  await assert.rejects(copy({ tg, store, key: '1>2>anon', stop: () => false, sleep: async () => {} }), /não permite encaminhar/)
  assert.equal(store.getItem('hist'), null)
})

const base = (tg, store, extra) => ({ tg, store, key: '1>2>anon', stop: () => false, sleep: async () => {}, ...extra })
const fake = (ids, sent, bad = []) => ({
  async getMessages(_, list) { return list.map(i => ids.includes(i) ? m(i) : null) },
  async *iterHistory() { for (const i of [...ids].reverse()) yield m(i) },
  async forwardMessagesById({ messages }) {
    if (messages.some(i => bad.includes(i))) throw Object.assign(Error('x'), { text: 'MESSAGE_ID_INVALID' })
    sent.push(...messages)
  },
})
test('mensagem recusada vira pendência e é tentada de novo', async () => {
  const store = mem(), sent = [], bad = [2]
  await copy(base(fake([1, 2, 3], sent, bad), store))
  let [e] = entries(store)
  assert.deepEqual([sent, e.count, e.last, e.pend], [[1, 3], 2, 3, [[2]]])
  bad.length = 0
  await copy(base(fake([1, 2, 3], sent, bad), store))
  ;[e] = entries(store)
  assert.deepEqual([sent, e.count, e.pend], [[1, 3, 2], 3, []])
})
test('cancelar não envia; PEER_FLOOD pausa a conta por 24h', async () => {
  const store = mem(), sent = []
  await copy(base(fake([1], sent), store, { confirm: async () => false }))
  assert.equal(sent.length, 0)
  const tg = { ...fake([1], sent), async forwardMessagesById() { throw Object.assign(Error('f'), { text: 'PEER_FLOOD' }) } }
  await assert.rejects(copy(base(tg, store)))
  await assert.rejects(copy(base(fake([1], sent), store)), /pausadas/)
})
test('os três tipos de exclusão atingem só o alvo', () => {
  const store = mem(), r = { last: 5, count: 5, pend: [] }
  merge(store, JSON.stringify({ tgcopy: 1, hist: { '1>2>anon': r, '1>2>fwd': r, '2>3>anon': r, '4>5>anon': r } }))
  const all = entries(store)
  assert.equal(matching(all, { chat: 2 }).length, 3)
  assert.equal(matching(all, { from: 1, to: 2 }).length, 2)
  assert.equal(matching(all, { from: 1, to: 2, method: 'fwd' }).length, 1)
  remove(store, matching(all, { chat: 2 }).map(e => e.key))
  assert.deepEqual(entries(store).map(e => e.key), ['4>5>anon'])
})
test('importar não recua o histórico nem aceita lixo', () => {
  const store = mem()
  const file = last => JSON.stringify({ tgcopy: 1, hist: { '1>2>anon': { last, count: last, pend: [] } } })
  merge(store, file(9)); merge(store, file(3))
  assert.equal(entries(store)[0].last, 9)
  assert.throws(() => merge(store, '{"a":1}'))
  assert.throws(() => merge(store, 'x'))
  const other = mem(); merge(other, dump(store)); assert.deepEqual(entries(other), entries(store))
})
test('ponto de retomada da versão anterior é aproveitado', async () => {
  const store = mem(), sent = []
  store.setItem(await legacyKey(1, 2), 2)
  await adoptLegacy(store, 1, 2)
  await copy(base(fake([1, 2, 3], sent), store))
  assert.deepEqual(sent, [3])
  assert.equal(store.getItem(await legacyKey(1, 2)), null)
})

const doc = (id, d) => ({ id, raw: { _: 'message', media: { document: { id: d } } } })
const docs = (list, sent, bad = []) => ({
  async *iterHistory() { yield* [...list].reverse() },
  async forwardMessagesById({ messages }) { if (messages.some(i => bad.includes(i))) throw Error('MEDIA_EMPTY'); sent.push(...messages) },
})
test('mídia repetida é ignorada por destino, entre origens, e apagar o registro a libera', async () => {
  const store = mem(), sent = []
  await copy(base(docs([doc(1, '7'), doc(2, '7')], sent), store))
  await copy(base(docs([doc(5, '7')], sent), store, { key: '3>2>anon' }))
  assert.deepEqual(sent, [1])
  remove(store, ['1>2>anon', '3>2>anon'])
  await copy(base(docs([doc(5, '7')], sent), store, { key: '3>2>anon' }))
  assert.deepEqual(sent, [1, 5])
})
test('se o primeiro exemplar é recusado, o repetido é enviado', async () => {
  const store = mem(), sent = []
  await copy(base(docs([doc(1, '7'), doc(2, '7')], sent, [1]), store))
  assert.deepEqual(sent, [2])
})
test('histórico da Sessão 79 é convertido sem perder nada', async () => {
  const store = mem(), sent = []
  store.setItem('hist', '[{"ck":"cp:x","from":1,"to":2}]'); store.setItem('cp:x', 4); store.setItem('dd:2', '["7"]')
  assert.deepEqual(entries(store).map(e => [e.key, e.last, e.media, e.old]), [['1>2>anon', 4, ['7'], true]])
  assert.equal(store.getItem('dd:2'), null)
  await copy(base(docs([doc(4, '8'), doc(5, '7'), doc(6, '9')], sent), store))
  assert.deepEqual(sent, [6])
})

test('destinos do mesmo grupo não repetem mídia; fora do grupo, repetem', async () => {
  const store = mem(), sent = []
  addGroup(store, 'A'); setGroup(store, 2, 'A'); setGroup(store, 4, 'A')
  await copy(base(docs([doc(1, '7')], sent), store))
  await copy(base(docs([doc(5, '7')], sent), store, { key: '3>4>anon' }))
  assert.deepEqual(sent, [1])
  await copy(base(docs([doc(6, '7')], sent), store, { key: '3>8>anon' }))
  await copy(base(docs([doc(9, '7')], sent), store, { key: '1>4>fwd', method: 'fwd' }))
  assert.deepEqual(sent, [1, 6, 9])
})
test('um destino fica em um grupo só e os grupos vão no arquivo', () => {
  const store = mem()
  addGroup(store, 'A'); addGroup(store, 'B'); setGroup(store, 2, 'A'); setGroup(store, 2, 'B')
  assert.deepEqual(groups(store), [{ name: 'A', ids: [] }, { name: 'B', ids: [2] }])
  assert.throws(() => addGroup(store, 'a'))
  const other = mem(); merge(other, dump(store))
  assert.deepEqual(groups(other), groups(store))
})

test('pausa proporcional às mensagens, também entre cópias', async () => {
  const store = mem(); let waited = 0
  const sleep = async ms => { waited += ms }, now = () => 1000
  await copy(base(docs([doc(1, '1'), doc(2, '2')], []), store, { sleep, now }))
  assert.equal(waited, 0)
  await copy(base(docs([doc(3, '3')], []), store, { sleep, now }))
  assert.ok(waited >= 3000 && waited <= 6000)
})
test('3 pausas seguidas suspendem o destino', async () => {
  const store = mem()
  const tg = { ...docs([doc(1, '1')], []), async forwardMessagesById() { throw Object.assign(Error('FLOOD'), { seconds: 1 }) } }
  await assert.rejects(copy(base(tg, store)), /4h/)
  await assert.rejects(copy(base(tg, store)), /neste destino/)
})

const raw = [
  { id: 1, _: 'message', message: 'oi', media: { _: 'messageMediaPhoto', photo: { id: 7, accessHash: 1 } } },
  { id: 2, _: 'message', message: '', media: { _: 'messageMediaDocument', document: { id: 8, accessHash: 1, mimeType: 'video/mp4' } } },
  { id: 3, _: 'message', message: '', media: { _: 'messageMediaPoll' } },
]
const builder = calls => ({
  async *iterHistory() { for (const r of [...raw].reverse()) yield { id: r.id, raw: r } },
  async getMessages(_, ids) { return ids.map(i => ({ raw: raw[i - 1] })) },
  async call(q) { calls.push(q._ + (q.media?.spoiler ? '+borrado' : '') + (q.noWebpage ? '+semprevia' : '')) },
  async forwardMessagesById({ messages }) { calls.push('fwd ' + messages) },
})
for (const [method, expected, count] of [
  ['spoiler', ['messages.sendMedia+borrado', 'messages.sendMedia+borrado', 'fwd 3'], 3],
  ['plain', ['messages.sendMessage+semprevia', 'fwd 3'], 2],
]) test('método ' + method, async () => {
  const store = mem(), calls = []
  await copy(base(builder(calls), store, { key: '1>2>' + method, method, randomId: () => 1 }))
  const [e] = entries(store)
  assert.deepEqual([calls, e.count, e.last], [expected, count, 3])
})

test('opções impossíveis se ajustam e as chaves antigas continuam valendo', () => {
  assert.equal(keyOf(DEFAULTS), 'anon')
  assert.equal(keyOf(fit({ ...DEFAULTS, author: true }, 'author')), 'fwd')
  assert.equal(keyOf(fit({ ...DEFAULTS, author: true, caption: false }, 'caption')), 'nocap')
  assert.equal(keyOf(fit({ ...DEFAULTS, media: false, spoiler: true }, 'spoiler')), 'spoiler')
  for (const k of ['anon', 'nocap', 'fwd', 'spoiler', 'text', 'plain']) assert.equal(keyOf(METHODS[k].flags), k)
})

test('pendência apagada na origem é esquecida', async () => {
  const store = mem(), sent = []
  await copy(base(fake([1, 2], sent, [2]), store))
  await copy(base(fake([1], sent), store))
  const [e] = entries(store)
  assert.deepEqual([sent, e.pend, e.count], [[1], [], 1])
})

test('registro de envio: só números e códigos, sem dados privados, baixável', async () => {
  const { dumpLog } = await import('./core.js')
  const store = mem(); let calls = 0
  store.setItem('logon', '1')
  const tg = { async *iterHistory() { yield m(3); yield m(2); yield m(1) },
    async forwardMessagesById() { if (calls++ === 0) throw Object.assign(Error('Maria Silva'), { seconds: 7, text: 'FLOOD_WAIT_7' }) } }
  await copy({ tg, store, key: '111>222>anon', stop: () => false, sleep: async () => {}, from: 'SEGREDO-FROM', to: 'SEGREDO-TO' })
  const out = dumpLog(store), d = JSON.parse(out)
  const ev = d.eventos.map(x => x.e)
  assert.deepEqual(ev, ['inicio', 'erro', 'ajuste', 'envio', 'fim'])
  assert.equal(d.eventos[1].cod, 'FLOOD_WAIT_N'); assert.equal(d.eventos[1].s, 7)
  for (const bad of ['111', '222', 'Maria', 'SEGREDO']) assert.ok(!out.includes(bad), bad)
  const t2 = mem(); t2.setItem('logon', '1'); await assert.rejects(copy({ tg: { async *iterHistory() { yield m(1) }, async forwardMessagesById() { throw Error('Chat do João') } }, store: t2, key: '1>2>anon', stop: () => false, sleep: async () => {} }))
  assert.ok(!dumpLog(t2).includes('João'))
})

test('Sessão 91: recusa respeita o ritmo e quiz é explicado', async () => {
  const o = {}, store = { getItem: k => o[k] ?? null, setItem: (k, v) => { o[k] = String(v) }, removeItem: k => { delete o[k] } }
  const msg = id => ({ id, raw: { _: 'message', id, media: { _: 'messageMediaPoll' } } })
  let clock = 1e12, screen = ''
  const times = [], fail = async () => { times.push(clock); throw Object.assign(Error('x'), { text: 'QUIZ_ANSWER_MISSING' }) }
  const tg = { async *iterHistory() { yield msg(2); yield msg(1) }, getMessages: async (c, ids) => ids.map(msg), forwardMessagesById: fail, call: fail }
  await copy({ tg, from: 1, to: 2, key: '1>2>anon', store, randomId: () => 1, stop: () => false, now: () => clock, sleep: async ms => { clock += ms }, log: t => { screen = t } })
  assert.ok(times.at(-1) - times.at(-2) >= 1400, String(times))
  assert.match(screen, /Quizzes \(2\)/)
})

test('Sessão 93: registro só aceita campos permitidos, com tempo relativo', async () => {
  const { logEvent, dumpLog, BUILD } = await import('./core.js')
  const { readFileSync } = await import('node:fs')
  const store = mem()
  store.setItem('logon', '1')
  store.setItem('ratelog', JSON.stringify([{ t: 1700000000, e: 'envio', nome: 'Maria', chat: 123456, cod: 'texto livre', modo: 'Maria' }]))
  logEvent(store, { e: 'oculto', telefone: '+5571', tipo: 'Maria' }, () => 1700000009000)
  assert.deepEqual(JSON.parse(dumpLog(store)).eventos, [{ t: 0, e: 'envio' }, { t: 9, e: 'oculto' }])
  assert.ok(readFileSync(new URL('./index.html', import.meta.url), 'utf8').includes(`TG Copy ${BUILD}<`))
})

test('Sessão 94: pausa curta escondida é vista; falta de espaço não perde o histórico', async () => {
  const { noteRpc, dumpLog, remove } = await import('./core.js')
  const store = mem()
  store.setItem('logon', '1')
  noteRpc(store, 'messages.getHistory', 'FLOOD_WAIT_5'); assert.equal(ritmo.status(store).rate, 30)
  noteRpc(store, 'messages.sendMedia', undefined); assert.equal(ritmo.status(store).rate, 30)
  noteRpc(store, 'messages.sendMedia', 'FLOOD_WAIT_5'); assert.equal(ritmo.status(store).rate, 26)
  assert.deepEqual(JSON.parse(dumpLog(store)).eventos.map(e => e.etapa).filter(Boolean), ['leitura', 'envio'])
  const set = store.setItem, gone = []
  store.removeItem = k => gone.push(k)
  store.setItem = (k, v) => { if (k === 'hist' && !gone.includes('ratelog')) throw Error('quota'); set(k, v) }
  remove(store, [])
  assert.deepEqual(gone, ['ratelog'])
})

test('Sessão 95: intervalo conta do início do envio; chamada demorada conta do fim', async () => {
  const run = async took => {
    const store = mem(); let clock = 1000
    const tg = { ...fake([1], []), async forwardMessagesById() { clock += took } }
    await copy(base(tg, store, { now: () => clock, sleep: async ms => { clock += ms } }))
    return Number(store.getItem('next'))
  }
  const near = (v, lo, hi) => assert.ok(v >= lo && v <= hi, String(v))
  near(await run(400), 2500, 4000)     // início (1000) + 1,5 a 3 s
  near(await run(20000), 22500, 24000) // fim (21000) + 1,5 a 3 s
})
test('Sessão 95: quiz pendente sem resposta não é pedido de novo; respondido vai', async () => {
  const store = mem(), sent = []
  let results = [{ option: 0 }]
  const quiz = () => ({ id: 2, raw: { _: 'message', media: { _: 'messageMediaPoll', poll: { quiz: true }, results: { results } } } })
  const tg = {
    async getMessages(_, ids) { return ids.map(i => i === 2 ? quiz() : m(i)) },
    async *iterHistory(_, { minId }) { for (const x of [m(3), quiz(), m(1)]) if (x.id > minId) yield x },
    async forwardMessagesById({ messages }) {
      sent.push([...messages])
      if (messages.includes(2) && !results[0].chosen) throw Object.assign(Error('x'), { text: 'QUIZ_ANSWER_MISSING' })
    },
  }
  await copy(base(tg, store))
  sent.length = 0
  await copy(base(tg, store))
  assert.deepEqual([sent, entries(store)[0].pend], [[], [[2]]])
  results = [{ option: 0, chosen: true, correct: true }]
  await copy(base(tg, store))
  assert.deepEqual([sent, entries(store)[0].pend, entries(store)[0].count], [[[2]], [], 3])
})

// relógio de mentira: simula envios seguidos, um por pedido
const sim = (store, calls, gap, t0, n = 1) => { for (let i = 0; i < calls; i++) ritmo.ok(store, n, t0 + i * gap); return t0 + calls * gap }

test('ritmo: começa moderado, sobe sozinho e nunca passa do máximo', () => {
  const store = mem()
  assert.equal(ritmo.status(store, 0).rate, ritmo.START)
  sim(store, 150, 2000, 1e12)
  assert.equal(ritmo.status(store, 1e12 + 300000).rate, 33)
  sim(store, 300, 1, 2e12, 10)
  assert.equal(ritmo.status(store, 2e12 + 400).rate, ritmo.MAX)
})
test('ritmo: aprende com a pausa, conta o episódio uma vez e relaxa depois de 7 dias', () => {
  const store = mem(); let t = 1e12
  sim(store, 300, 1, t, 10)
  t = sim(store, 1200, 1800, t + 1000)
  const before = ritmo.status(store, t)
  ritmo.flood(store, 1185, t)
  const a = ritmo.status(store, t)
  assert.ok(a.rate <= before.rate * 0.6 && a.top < before.rate && a.cap < before.used, JSON.stringify([before, a]))
  // o mesmo aviso de novo e as esperas curtas que sobram não castigam outra vez
  for (const [s, after] of [[1185, 0], [65, 1210000], [57, 1300000]]) assert.equal(ritmo.flood(store, s, t + after), null)
  assert.equal(ritmo.status(store, t).hits, 1)
  // sem pausas, sobe só até o teto aprendido
  sim(store, 400, 1, t + 2 * 3600000, 10)
  assert.equal(ritmo.status(store, t + 3 * 3600000).rate, a.top)
  assert.ok(ritmo.status(store, t + 20 * 86400000).top > a.top)
})
test('ritmo: cota da hora espalha os envios e depois espera abrir vaga', () => {
  const store = mem(), t = 1e12
  ritmo.state(store, t)
  store.setItem('janela', JSON.stringify(Array.from({ length: 1000 }, (_, i) => [t - 1000000 + i, 1])))
  assert.equal(ritmo.status(store, t).mode, 'poupando')
  assert.ok(ritmo.interval(store, 1, t, 0.5) >= 3000)
  store.setItem('janela', JSON.stringify(Array.from({ length: ritmo.CAP_START }, (_, i) => [t - 1200000 + i, 1])))
  assert.equal(ritmo.room(store, t), 2400000)
})
test('ritmo: primeiro uso aprende com o registro que já existe; lixo não quebra', () => {
  const now = 1e12, store = mem(), events = []
  for (let i = 0; i < 1500; i++) events.push({ t: now / 1000 - 1800 + i * 1.1, e: 'envio', n: 1 })
  events.push({ t: now / 1000 - 100, e: 'pausa', etapa: 'envio', s: 1185 })
  events.push({ t: now / 1000 - 100, e: 'erro', http: 420, cod: 'OUTRO', s: 1185 }) // o mesmo aviso, registrado duas vezes
  store.setItem('ratelog', JSON.stringify(events))
  const s = ritmo.status(store, now)
  assert.ok(s.hits === 1 && s.top < 50 && s.rate < 35 && s.cap <= 1125, JSON.stringify(s))
  for (const bad of ['lixo', '{}', '{"rate":999}']) {
    const b = mem(); b.setItem('ritmo', bad); b.setItem('janela', bad); b.setItem('ratelog', bad)
    assert.equal(ritmo.status(b, now).rate, ritmo.START)
  }
})
test('ritmo: o que foi aprendido vai junto do histórico e vale o mais cauteloso', () => {
  const a = mem(), b = mem()
  ritmo.flood(a, 1000)
  merge(b, dump(a))
  assert.equal(ritmo.status(b).top, ritmo.status(a).top)
  merge(a, dump(mem()))
  assert.ok(ritmo.status(a).top < ritmo.MAX)
})
test('aviso de demora não dispara durante a pausa pedida pelo Telegram', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const store = mem(); let first = true
  store.setItem('logon', '1')
  const tg = { ...fake([1], []), async forwardMessagesById() { if (first) { first = false; throw Object.assign(Error('x'), { seconds: 100, text: 'FLOOD_WAIT_%d' }) } } }
  await copy(base(tg, store, { sleep: async () => { t.mock.timers.tick(40000) } }))
  const ev = JSON.parse(store.getItem('ratelog'))
  assert.ok(!ev.some(e => e.e === 'lento'))
  assert.equal(ev.find(e => e.e === 'erro').cod, 'FLOOD_WAIT_N')
})

test('Sessão 97: previsão respeita a cota por hora e espera do Telegram vira português', async () => {
  const store = mem()
  assert.equal(ritmo.estimate(store, [100, 100]), 7)
  assert.ok(ritmo.estimate(store, Array(2086).fill(1)) >= 85) // pela velocidade seriam 70
  assert.equal(ritmo.duration(1), '1 minuto')
  assert.equal(ritmo.duration(443), '7 h 23 min')
  const tg = { async *iterHistory() { throw Object.assign(Error('x'), { text: 'FLOOD_WAIT_%d', seconds: 1185 }) } }
  await assert.rejects(copy({ tg, store, key: '1>2>anon', stop: () => false, sleep: async () => {} }), /esperar 20 minutos/)
})

test('Sessão 97: pausa longa ganha folga antes de tentar de novo', async () => {
  let clock = 1e12, first = true
  const times = [], tg = { async *iterHistory() { yield m(1) }, async forwardMessagesById() { times.push(clock); if (first) { first = false; throw Object.assign(Error('x'), { text: 'FLOOD_WAIT_%d', seconds: 1185, code: 420 }) } } }
  const real = Date.now
  Date.now = () => clock
  try { await copy({ tg, store: mem(), key: '1>2>anon', stop: () => false, now: () => clock, sleep: async ms => { clock += ms } }) } finally { Date.now = real }
  assert.ok((times[1] - times[0]) / 1000 >= 1185 + 290, String(times))
})

test('Sessão 98: envio remontado lê em bloco', async () => {
  let reads = 0, sends = 0
  const msg = id => ({ id, raw: { _: 'message', id, message: 'oi' } })
  const tg = { async *iterHistory() { yield msg(3); yield msg(2); yield msg(1) }, async getMessages(_, ids) { reads++; return ids.map(msg) }, async call() { sends++ } }
  await copy({ tg, store: mem(), from: 1, to: 2, method: 'plain', key: '1>2>plain', randomId: () => 1, stop: () => false, sleep: async () => {} })
  assert.deepEqual([reads, sends], [1, 3])
})

// ---- TG Copy 22: várias origens, filtros, proteções e links
const multi = (chats, sent, bad = {}) => ({
  async *iterHistory(from, { minId }) { if (bad[from] === 'ler') throw Object.assign(Error('x'), { text: 'CHANNEL_PRIVATE', code: 400 }); for (const x of [...chats[from]].reverse()) if (x.id > minId) yield x },
  async getMessages(from, ids) { return ids.map(i => chats[from].find(x => x.id === i) ?? null) },
  async forwardMessagesById({ fromChatId, messages, silent }) {
    if (bad[fromChatId] === 'enviar') throw Object.assign(Error('x'), { text: 'CHAT_FORWARDS_RESTRICTED', code: 400 })
    sent.push([fromChatId, ...messages, ...(silent ? ['mudo'] : [])])
  },
})
const src = (...ids) => ids.map(id => ({ from: id, key: `${id}>9>anon`, method: 'anon' }))
const run = (tg, store, sources, extra) => copy({ tg, to: 9, sources, store, stop: () => false, sleep: async () => {}, ...extra })

test('várias origens: uma confirmação, em ordem, sem repetir mídia entre elas', async () => {
  const store = mem(), sent = [], asked = []
  await run(multi({ 1: [doc(1, '7')], 2: [doc(1, '7'), m(2)] }, sent), store, src(1, 2), { confirm: async s => { asked.push(s); return true } })
  assert.deepEqual(sent, [[1, 1], [2, 2]])
  assert.equal(asked.length, 1)
  assert.deepEqual(asked[0].per.map(p => [p.from, p.fresh]), [[1, 1], [2, 2]])
  assert.deepEqual(entries(store).map(e => [e.from, e.last, e.count]), [[1, 1, 1], [2, 2, 1]])
})
test('várias origens: a que falha na leitura ou no envio não derruba as outras', async () => {
  for (const how of ['ler', 'enviar']) {
    const store = mem(), sent = []
    let screen = ''
    await run(multi({ 1: [m(1)], 2: [m(1)], 3: [m(1)] }, sent, { 2: how }), store, src(1, 2, 3), { log: t => { screen = t } })
    assert.deepEqual(sent, [[1, 1], [3, 1]], how)
    assert.match(screen, /falharam: 1/)
    assert.ok(!entries(store).some(e => e.from === 2))
  }
})
test('várias origens: pausa da conta para tudo', async () => {
  const tg = { ...multi({ 1: [m(1)], 2: [m(1)] }, []), async *iterHistory() { throw Object.assign(Error('x'), { seconds: 90, text: 'FLOOD_WAIT_%d', code: 420 }) } }
  await assert.rejects(run(tg, mem(), src(1, 2)), /esperar 2 minutos/)
})
test('filtro por tipo não faz a cópia completa duplicar nem pular', async () => {
  const store = mem(), sent = []
  const photo = (id, p) => ({ id, raw: { _: 'message', media: { _: 'messageMediaPhoto', photo: { id: p } } } })
  const tg = multi({ 1: [m(1), photo(2, '5'), m(3)] }, sent)
  await run(tg, store, [{ from: 1, key: '1>9>anon+photo', method: 'anon+photo' }])
  await run(tg, store, src(1))
  assert.deepEqual(sent, [[1, 2], [1, 1, 3]])
  await run(tg, store, [{ from: 1, key: '1>9>anon+photo', method: 'anon+photo' }])
  assert.equal(sent.length, 2)
  const other = mem(); merge(other, dump(store))
  assert.deepEqual(entries(other), entries(store))
  assert.throws(() => merge(mem(), JSON.stringify({ tgcopy: 1, hist: { '1>9>anon+lixo': { last: 1, count: 1, pend: [] } } })))
})
test('protegidas, autodestrutivas e a cópia do histórico nunca saem', async () => {
  const sent = [], bad = [
    { id: 1, raw: { _: 'message', noforwards: true } },
    { id: 2, raw: { _: 'message', media: { _: 'messageMediaPhoto', ttlSeconds: 10, photo: { id: 1 } } } },
    { id: 3, raw: { _: 'message', media: { document: { id: 2, attributes: [{ _: 'documentAttributeFilename', fileName: BACKUP_NAME }] } } } },
  ]
  await run(multi({ 1: [...bad, m(4)] }, sent), mem(), src(1))
  assert.deepEqual(sent, [[1, 4]])
})
test('data inicial e envio sem som', async () => {
  const sent = [], at = (id, day) => ({ id, raw: { _: 'message', date: day * 86400 } })
  await run(multi({ 1: [at(1, 1), at(2, 5), at(3, 9)] }, sent), mem(), src(1), { since: 5 * 86400000, silent: true })
  assert.deepEqual(sent, [[1, 2, 3, 'mudo']])
})
test('sem som também no envio remontado', async () => {
  const calls = []
  const tg = { ...builder(calls), async call(q) { calls.push(q.silent) } }
  await copy(base(tg, mem(), { key: '1>2>plain', method: 'plain', randomId: () => 1, silent: true }))
  assert.equal(calls[0], true)
})
test('links de mensagem, tipos de mídia e o último jeito do caminho', () => {
  assert.deepEqual(parseLink('https://t.me/c/123/45'), { id: -1000000000123, msg: 45 })
  assert.deepEqual(parseLink('t.me/c/123/7/45?single'), { id: -1000000000123, msg: 45 })
  assert.deepEqual(parseLink('https://t.me/Canal_X/9'), { username: 'canal_x', msg: 9 })
  for (const x of ['t.me/canal', 'https://exemplo.com/a/1', 'Canal Alfa', '']) assert.equal(parseLink(x), null)
  const d = (...a) => mediaType({ media: { document: { attributes: a.map(_ => ({ _ })) } } })
  assert.deepEqual([d(), d('documentAttributeVideo'), d('documentAttributeAudio'), d('documentAttributeSticker', 'documentAttributeVideo')], ['file', 'video', 'audio', null])
  assert.equal(joinMethod('anon', ['video', 'photo']), 'anon+photo.video')
  assert.equal(joinMethod('text', ['photo']), 'text')
  assert.equal(remembered([{ from: 1, to: 2, method: 'fwd', at: 1 }, { from: 1, to: 2, method: 'anon', at: 9 }], 1, 2), 'anon')
})

test('Sessão 99: registro desligado por padrão, vence em 30 dias e resiste a lixo', async () => {
  const { logEvent, dumpLog, pruneLog, LOG_DAYS } = await import('./core.js')
  const store = mem(), now = 1e12, old = now / 1000 - (LOG_DAYS + 1) * 86400
  logEvent(store, { e: 'envio', n: 1 }, () => now)
  assert.equal(store.getItem('ratelog'), null)
  store.setItem('logon', '1'); store.setItem('ratelog', '{}')
  logEvent(store, { e: 'envio', n: 3 }, () => now)
  assert.deepEqual(JSON.parse(dumpLog(store)).resumo, { envios: 1, mensagens: 3, pausas: 0, erros: {} })
  store.setItem('ratelog', JSON.stringify([{ t: old, e: 'envio' }]))
  pruneLog(store, now)
  assert.equal(store.getItem('ratelog'), null)
})
test('Sessão 99: apagar tudo remove os dados do app e mantém a proteção da conta', async () => {
  const { eraseAll } = await import('./core.js')
  const o = { vault: 'x', hist: '{}', groups: '[]', job: '{}', 'cool:1': '1', 'cool:2': '9000', quarantine: '9000', ritmo: '{}', outro: 'de outro site' }
  const store = { get length() { return Object.keys(o).length }, key: i => Object.keys(o)[i], getItem: k => o[k] ?? null, removeItem: k => { delete o[k] } }
  eraseAll(store, 5000)
  assert.deepEqual(Object.keys(o).sort(), ['cool:2', 'outro', 'quarantine', 'ritmo'])
})
test('Sessão 99: importar descarta campos desconhecidos', () => {
  const store = mem()
  merge(store, JSON.stringify({ tgcopy: 1, hist: { '1>2>anon': { last: 1, count: 1, pend: [], nome: 'Maria' } } }))
  assert.ok(!dump(store).includes('Maria'))
})
