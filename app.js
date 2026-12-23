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
// mensagens em ordem crescente; um álbum nunca é dividido entre lotes
export function batches(msgs, size = 100) {
  const out = []
  let cur = []
  for (let i = 0; i < msgs.length;) {
    let j = i + 1
    while (msgs[i].g && j < msgs.length && msgs[j].g === msgs[i].g) j++
    if (cur.length + j - i > size) { out.push(cur); cur = [] }
    while (i < j) cur.push(msgs[i++].id)
  }
  if (cur.length) out.push(cur)
  return out
}
export async function copy({ tg, from, to, store, ck, stop, sleep, log = () => {} }) {
  const last = Number(store.getItem(ck) || 0), msgs = []
  const fail = step => e => { throw Error(`${step}: ${e.message}`) }
  try { for await (const m of tg.iterHistory(from, { minId: last, limit: Infinity })) {
    if (stop()) return log('Parado')
    if (m.id > last && m.raw._ !== 'messageService') msgs.push({ id: m.id, g: m.raw.groupedId ? String(m.raw.groupedId) : null })
    log(`Lendo histórico: ${msgs.length}`)
  }
  } catch (e) { fail('Ao ler a origem')(e) }
  msgs.reverse()
  let done = 0
  for (const ids of batches(msgs)) {
    for (;;) {
      if (stop()) return log('Parado')
      try {
        await tg.forwardMessagesById({ fromChatId: from, toChatId: to, messages: ids, noAuthor: true })
        break
      } catch (e) {
        if (!e.seconds) fail('Ao enviar ao destino')(e)
        log(`Telegram pediu espera de ${e.seconds}s`)
        await sleep((e.seconds + 1) * 1000)
      }
    }
    store.setItem(ck, ids.at(-1))
    log(`Copiadas ${done += ids.length} de ${msgs.length}`)
    await sleep(3000)
  }
  log('Concluído')
}

if (globalThis.document) {
  const $ = id => document.getElementById(id), log = t => { $('log').textContent = t }
  let tg, busy, stopped
  const peers = new Map()
  document.querySelector('h1').textContent = 'TG Copy 3'
  const run = async f => {
    if (busy) return
    busy = true
    try { await f() } catch (e) { log('Erro: ' + e.message) } finally { busy = false }
  }
  const ask = (label, type = 'text') => new Promise(ok => {
    $('q').textContent = label; $('ans').type = type; $('ans').value = ''; $('ask').hidden = false; $('ans').focus()
    $('ask').onsubmit = e => { e.preventDefault(); $('ask').hidden = true; ok($('ans').value) }
  })
  $('open').onclick = () => run(async () => {
    const pass = $('pass').value, saved = localStorage.getItem('vault')
    if (pass.length < 12) throw Error('Use uma senha com 12 ou mais caracteres')
    // um erro de digitação na criação trancaria o cofre para sempre
    if (!saved && await ask('Repita a senha do cofre', 'password') !== pass) throw Error('As senhas não conferem')
    const v = saved ? await unseal(pass, saved) : { apiId: Number(await ask('API ID')), apiHash: (await ask('API Hash', 'password')).trim() }
    const { TelegramClient } = await import('@mtcute/web'), { MemoryStorage } = await import('@mtcute/core')
    tg = new TelegramClient({ apiId: v.apiId, apiHash: v.apiHash, storage: new MemoryStorage() })
    await tg.start({ session: v.session, phone: () => ask('Telefone (+55…)'), code: () => ask('Código recebido'), password: () => ask('Senha de duas etapas', 'password') })
    v.session = await tg.exportSession()
    localStorage.setItem('vault', await seal(pass, v))
    $('pass').value = ''
    for (const s of ['from', 'to']) $(s).length = 0
    for await (const d of tg.iterDialogs()) {
      const p = d.peer ?? d.chat
      if (p.raw?.deactivated) continue
      // guarda o endereço completo agora: o cache pode trocá-lo por uma cópia "min", recusada pelo Telegram
      peers.set(p.id, p.inputPeer)
      for (const s of ['from', 'to']) $(s).add(new Option(p.displayName, p.id))
    }
    $('login').hidden = true; $('main').hidden = false; log('Conectado')
  })
  $('go').onclick = () => run(async () => {
    const from = Number($('from').value), to = Number($('to').value)
    if (from === to) throw Error('Origem e destino são iguais')
    stopped = false
    const ck = 'cp:' + b64(await crypto.subtle.digest('SHA-256', te.encode(from + ':' + to)))
    await navigator.locks.request('tg-copy', { ifAvailable: true }, async free => {
      if (!free) throw Error('Já há uma cópia em outra aba')
      const awake = await navigator.wakeLock?.request('screen').catch(() => null)
      try {
        await copy({ tg, from: peers.get(from), to: peers.get(to), ck, store: localStorage, stop: () => stopped, sleep: ms => new Promise(r => setTimeout(r, ms)), log })
      } finally { await awake?.release() }
    })
  })
  $('stop').onclick = () => { stopped = true }
  $('wipe').onclick = async () => {
    if (!confirm('Apagar a sessão deste aparelho?')) return
    stopped = true
    await tg?.call({ _: 'auth.logOut' }).catch(() => {})
    localStorage.clear(); location.reload()
  }
}
