import { test } from 'node:test'
import assert from 'node:assert/strict'
import { seal, unseal, batches, copy, entries, matching, remove, merge, dump, adoptLegacy, legacyKey, groups, addGroup, setGroup, DEFAULTS, keyOf, fit, METHODS } from './core.js'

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

test('ritmo adaptativo: acelera sem pausas, volta ao piso e trava após FloodWait', async () => {
  const { speedUp, speedReset, paceNow, PACE, PACE_FAST } = await import('./core.js')
  const store = mem(); let t = 0; const now = () => t
  assert.deepEqual(paceNow(store), PACE)
  for (let i = 0; i < 4; i++) speedUp(store, 100, now)
  assert.deepEqual(paceNow(store), [1000, 2000])
  speedUp(store, 499, now); assert.deepEqual(paceNow(store), [1000, 2000])
  speedUp(store, 501, now); assert.deepEqual(paceNow(store), PACE_FAST)
  speedReset(store, now); assert.deepEqual(paceNow(store), PACE)
  speedUp(store, 1000, now); assert.deepEqual(paceNow(store), PACE)
  t = 31 * 60000; speedUp(store, 200, now)
  assert.ok(paceNow(store)[0] < PACE[0] && paceNow(store)[0] > PACE_FAST[0])
  store.setItem('speed', 'lixo'); assert.deepEqual(paceNow(store), PACE)
})
test('cópia: FloodWait zera o ritmo acelerado', async () => {
  const { speedUp } = await import('./core.js')
  const store = mem(), now = () => Date.now()
  for (let i = 0; i < 3; i++) speedUp(store, 100, now)
  let flood = true
  const tg = { async *iterHistory() { yield m(2); yield m(1) },
    async forwardMessagesById() { if (flood) { flood = false; throw Object.assign(Error('x'), { seconds: 1, text: 'FLOOD_WAIT_1' }) } } }
  await copy({ tg, store, key: '1>2>anon', stop: () => false, sleep: async () => {} })
  assert.equal(JSON.parse(store.getItem('speed')).lvl, 0)
})

test('registro de envio: só números e códigos, sem dados privados, baixável', async () => {
  const { dumpLog } = await import('./core.js')
  const store = mem(); let calls = 0
  const tg = { async *iterHistory() { yield m(3); yield m(2); yield m(1) },
    async forwardMessagesById() { if (calls++ === 0) throw Object.assign(Error('Maria Silva'), { seconds: 7, text: 'FLOOD_WAIT_7' }) } }
  await copy({ tg, store, key: '111>222>anon', stop: () => false, sleep: async () => {}, from: 'SEGREDO-FROM', to: 'SEGREDO-TO' })
  const out = dumpLog(store), d = JSON.parse(out)
  const ev = d.eventos.map(x => x.e)
  assert.deepEqual(ev, ['inicio', 'erro', 'envio', 'fim'])
  assert.equal(d.eventos[1].cod, 'FLOOD_WAIT_N'); assert.equal(d.eventos[1].s, 7)
  for (const bad of ['111', '222', 'Maria', 'SEGREDO']) assert.ok(!out.includes(bad), bad)
  const t2 = mem(); await assert.rejects(copy({ tg: { async *iterHistory() { yield m(1) }, async forwardMessagesById() { throw Error('Chat do João') } }, store: t2, key: '1>2>anon', stop: () => false, sleep: async () => {} }))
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

test('Sessão 92: pausa no degrau máximo limita o teto por 7 dias', async () => {
  const { speedUp, speedReset, paceNow, PACE_FAST } = await import('./core.js')
  const store = mem(); let t = 0; const now = () => t
  speedUp(store, 5000, now); speedReset(store, now)
  t = 3600000; speedReset(store, now) // segunda pausa já no piso não rebaixa o teto
  t += 3600000; speedUp(store, 5000, now); assert.deepEqual(paceNow(store), [850, 1700])
  t += 8 * 86400000; speedUp(store, 500, now); assert.deepEqual(paceNow(store), PACE_FAST)
})

test('Sessão 93: registro só aceita campos permitidos, com tempo relativo', async () => {
  const { logEvent, dumpLog, BUILD } = await import('./core.js')
  const { readFileSync } = await import('node:fs')
  const store = mem()
  store.setItem('ratelog', JSON.stringify([{ t: 1700000000, e: 'envio', nome: 'Maria', chat: 123456, cod: 'texto livre', modo: 'Maria' }]))
  logEvent(store, { e: 'oculto', telefone: '+5571', tipo: 'Maria' }, () => 1700000009000)
  assert.deepEqual(JSON.parse(dumpLog(store)).eventos, [{ t: 0, e: 'envio' }, { t: 9, e: 'oculto' }])
  assert.ok(readFileSync(new URL('./index.html', import.meta.url), 'utf8').includes(`TG Copy ${BUILD}<`))
})

test('Sessão 94: pausa curta escondida é vista; falta de espaço não perde o histórico', async () => {
  const { noteRpc, speedUp, speedOf, dumpLog, remove } = await import('./core.js')
  const store = mem()
  speedUp(store, 400)
  noteRpc(store, 'messages.getHistory', 'FLOOD_WAIT_5'); assert.equal(speedOf(store).lvl, 4)
  noteRpc(store, 'messages.sendMedia', undefined); assert.equal(speedOf(store).lvl, 4)
  noteRpc(store, 'messages.sendMedia', 'FLOOD_WAIT_5'); assert.equal(speedOf(store).lvl, 0)
  assert.deepEqual(JSON.parse(dumpLog(store)).eventos.map(e => e.etapa), ['leitura', 'envio'])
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
test('Sessão 95: degrau guardado pela contagem antiga volta no máximo ao 3', async () => {
  const { speedOf, speedUp } = await import('./core.js')
  const store = mem()
  store.setItem('speed', JSON.stringify({ lvl: 4, ok: 400, calm: 0, cap: 6, capUntil: 0 }))
  assert.deepEqual([speedOf(store).lvl, speedOf(store).ok], [3, 0])
  speedUp(store, 100); speedUp(store, 7)
  assert.deepEqual([speedOf(store).lvl, speedOf(store).ok], [4, 7])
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
