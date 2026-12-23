import { test } from 'node:test'
import assert from 'node:assert/strict'
import { seal, unseal, batches, copy } from './app.js'

const m = (id, t = 'message') => ({ id, raw: { _: t } })
const mem = () => { const o = {}; return { getItem: k => o[k] ?? null, setItem: (k, v) => { o[k] = String(v) } } }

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
  const run = () => copy({ tg, store, ck: 'k', stop: () => false, sleep: async () => {} })
  await run(); history.unshift(m(4)); await run()
  assert.deepEqual(sent, [1, 3, 4])
})
test('erro definitivo não avança o ponto de retomada', async () => {
  const store = mem()
  const tg = { async *iterHistory() { yield m(1) }, async forwardMessagesById() { throw Error('CHAT_FORWARDS_RESTRICTED') } }
  await assert.rejects(copy({ tg, store, ck: 'k', stop: () => false, sleep: async () => {} }), /RESTRICTED/)
  assert.equal(store.getItem('k'), null)
})
