// executa o app.js real; só a tela (DOM) e a mtcute são simuladas
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
const dir = path.dirname(fileURLToPath(import.meta.url))
const w = fs.mkdtempSync(path.join(os.tmpdir(), 'tgcopy-'))
for (const p of ['web', 'core']) fs.mkdirSync(`${w}/node_modules/@mtcute/${p}`, { recursive: true })
const load = f => import(pathToFileURL(`${w}/${f.split('?')[0]}`).href + (f.includes('?') ? '?' + f.split('?')[1] : ''))
for (const f of ['app.js', 'core.js', 'ritmo.js', 'package.json']) fs.copyFileSync(`${dir}/${f}`, `${w}/${f}`)
const pkg = (p, j, files) => { fs.writeFileSync(`${w}/node_modules/${p}/package.json`, JSON.stringify(j)); for (const [n, c] of Object.entries(files)) fs.writeFileSync(`${w}/node_modules/${p}/${n}`, c) }
pkg('@mtcute/web', { type: 'module', exports: './i.js' }, { 'i.js': 'export class TelegramClient { constructor() { return globalThis.TG } }' })
pkg('@mtcute/core', { type: 'module', exports: { '.': './i.js', './utils.js': './u.js' } }, { 'i.js': 'export class MemoryStorage {}; export const networkMiddlewares = { basic: () => [] }; export const Dialog = {}, getMarkedPeerId = 0, InputMedia = {}, SearchFilters = {}', 'u.js': 'export const randomLong = () => 1' })
const els = {}
const make = () => ({ value: '', checked: false, hidden: false, dataset: {}, kids: [], textContent: '', append(...k) { this.kids.push(...k) }, prepend() {}, replaceChildren(...k) { this.kids = k }, add() {}, focus() {}, setAttribute() {}, addEventListener() {}, querySelector: () => make(), close(v) { this.returnValue = v ?? this.returnValue; this.onclose?.() }, showModal() { if (this === els.dlg) queueMicrotask(() => { this.lines = els.dbody.kids.map(p => p.textContent); this.close('yes') }) } })
globalThis.document = { getElementById: id => els[id] ??= make(), createElement: make, addEventListener() {}, removeEventListener() {}, hidden: false }
globalThis.window = { addEventListener() {}, removeEventListener() {} }
globalThis.addEventListener = () => {}
globalThis.Option = function () { return make() }
const o = {}; globalThis.localStorage = { getItem: k => o[k] ?? null, setItem: (k, v) => { o[k] = String(v) }, removeItem: k => { delete o[k] } }
Object.defineProperty(globalThis, 'navigator', { value: { locks: { request: (_, __, f) => f(true) } }, configurable: true })
const chat = (id, n) => ({ peer: { id, inputPeer: id, displayName: n, raw: {} } })
const sent = []
globalThis.TG = { start: async () => {}, exportSession: async () => 's', getFolders: async () => ({ filters: [] }),
  async *iterDialogs() { yield chat(1, 'Origem'); yield chat(2, 'Destino'); yield chat(3, 'Outra'); yield { peer: { id: -1000000000005, inputPeer: -1000000000005, displayName: 'Canal', raw: {} } } },
  async *iterHistory(_, { minId }) { for (let id = 10; id > minId; id--) yield { id, raw: { _: 'message' } } },
  async forwardMessagesById(a) { if (globalThis.fail) throw Error('rede caiu'); sent.push(a) } }
const wait = () => new Promise(r => setTimeout(r, 50))
const { seal } = await load('core.js')
o.vault = await seal('senha-bem-longa', { apiId: 1, apiHash: 'x', session: 's' })
const boot = async tag => { for (const k in els) delete els[k]; await load('app.js?' + tag); const $ = id => document.getElementById(id); $('pass').value = 'senha-bem-longa'; $('method').value = 'anon'; for (const i of ['after','to','since']) $(i).value = ''; els.login.onsubmit({ preventDefault() {} }); await new Promise(r => setTimeout(r, 1500)) }
const pickChat = (btn, label) => { els[btn].onclick(); els.list.kids.find(b => b.textContent === label).onclick() }

test('link de mensagem: escolher o destino depois não apaga o ponto de partida', async () => {
  await boot(1)
  els.pickfrom.onclick(); els.q2.value = 'https://t.me/c/5/8'; els.q2.oninput(); els.list.kids[0].onclick()
  pickChat('pickto', 'Destino')
  els.go.onclick(); await wait(); await new Promise(r => setTimeout(r, 1500))
  assert.equal(sent.flatMap(a => a.messages).join(), '8,9,10')
})
test('cópia retomada mantém o método escolhido para várias origens', async () => {
  for (const k in o) if (k !== 'vault') delete o[k]; sent.length = 0
  o.hist = JSON.stringify({ '1>2>fwd': { last: 5, count: 5, pend: [], at: 1 }, '3>2>fwd': { last: 5, count: 5, pend: [], at: 1 } })
  await boot(2)
  els.pickfrom.onclick(); for (const n of ['Origem', 'Outra']) els.list.kids.find(b => b.textContent === n).onclick()
  pickChat('pickto', 'Destino')
  els.how.onclick(); els.menu.kids[0].kids[1].onclick(); els.apply.onclick()
  globalThis.fail = true; els.go.onclick(); await new Promise(r => setTimeout(r, 1500)); globalThis.fail = false
  delete o.next
  await boot(3)
  els.go.onclick(); await new Promise(r => setTimeout(r, 6000))
  assert.deepEqual(sent.map(a => !!a.noAuthor), [true])
})
test('cópia retomada mantém o “pular até o nº”', async () => {
  for (const k in o) if (k !== 'vault') delete o[k]; sent.length = 0
  await boot(4)
  pickChat('pickfrom', 'Origem'); pickChat('pickto', 'Destino'); els.after.value = '8'
  globalThis.fail = true; els.go.onclick(); await new Promise(r => setTimeout(r, 1500)); globalThis.fail = false
  delete o.next
  await boot(5)
  els.go.onclick(); await new Promise(r => setTimeout(r, 1500))
  assert.equal(sent.flatMap(a => a.messages).join(), '9,10')
})
