// Sessão 96: velocidade que se ajusta sozinha.
// Aprende duas coisas com o que o Telegram faz: a VELOCIDADE (mensagens por minuto) e a
// COTA (pedidos de envio por hora). Sem pausas, sobe devagar; com pausa, recua e guarda um teto.
// Referências medidas nos registros reais: 54 msg/min passou em várias rodadas, mas cerca de
// 1.560 pedidos em 1 h terminaram numa pausa de 1.185 s. O Telegram não publica esses limites.
export const MIN = 10, START = 30, MAX = 55, CAP_MIN = 200, CAP_START = 1200, CAP_MAX = 1400
const STEP_MSGS = 150, STEP_UP = 3, CAP_UP = 25, CALL_GAP = 1500
const MINUTE = 60000, HOUR = 3600000, DAY = 86400000, CALM = 30 * MINUTE, HOLD = 7 * DAY
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const fresh = () => ({ rate: START, top: MAX, cap: CAP_START, capTop: CAP_MAX, ok: 0, calm: 0, ep: 0, epS: 0, hit: 0, hits: 0 })
const RANGE = { rate: [MIN, MAX], top: [MIN, MAX], cap: [CAP_MIN, CAP_MAX], capTop: [CAP_MIN, CAP_MAX] }
const valid = s => !!s && Object.keys(fresh()).every(k => Number.isFinite(s[k]))
const bounded = s => { for (const [k, [lo, hi]] of Object.entries(RANGE)) s[k] = clamp(s[k], lo, hi); return s }
const json = (store, key) => { try { return JSON.parse(store.getItem(key)) } catch { return null } }
const put = (store, key, v) => { try { store.setItem(key, JSON.stringify(v)) } catch {} }

// envios da última hora: [instante, mensagens], um por pedido ao Telegram
const recent = (list, now) => (Array.isArray(list) ? list : []).filter(x => x[0] > now - HOUR && x[0] <= now + MINUTE)
export const lastHour = (store, now = Date.now()) => recent(json(store, 'janela'), now)

// o teto aprendido volta a subir aos poucos depois de 7 dias sem pausa
export function limits(s, now) {
  const days = s.hit && now > s.hit + HOLD ? Math.floor((now - s.hit - HOLD) / DAY) + 1 : 0
  return { top: Math.min(MAX, s.top + 2 * days), capTop: Math.min(CAP_MAX, s.capTop + 50 * days) }
}

function penalize(s, calls, seconds, now, severe) {
  // o mesmo episódio é avisado mais de uma vez (biblioteca e app, ou esperas que sobram): conta uma
  if (!severe && now < s.ep && seconds <= (s.epS >= 30 ? Math.max(s.epS, 300) : 29)) {
    s.calm = Math.max(s.calm, now + CALM)
    return false
  }
  const lim = limits(s, now)
  s.top = lim.top; s.capTop = lim.capTop
  s.rate = Math.min(s.rate, lim.top); s.cap = Math.min(s.cap, lim.capTop)
  if (severe) Object.assign(s, { rate: MIN, top: MIN + 5, cap: CAP_MIN, capTop: CAP_MIN * 2 })
  else if (seconds < 30) s.rate = Math.max(MIN, s.rate * 0.85)
  else {
    s.top = Math.max(MIN + 5, Math.floor(s.rate * 0.85))
    s.cap = s.capTop = clamp(Math.floor((calls >= 300 ? calls : s.cap) * 0.75), CAP_MIN, s.capTop)
    s.rate = Math.max(MIN, Math.floor(s.rate * 0.6))
  }
  if (severe || seconds >= 30) s.hit = now
  s.ok = 0
  s.hits++
  s.calm = now + Math.max(CALM, 2 * seconds * 1000)
  s.ep = now + seconds * 1000 + (seconds >= 30 ? 10 * MINUTE : MINUTE)
  s.epS = seconds
  return true
}

// primeira vez: aprende com o registro de envio que já está no aparelho
export function learn(events, now) {
  const s = fresh(), window = []
  let clean = 0
  for (const e of Array.isArray(events) ? events : []) {
    const t = e?.t * 1000
    if (!Number.isFinite(t)) continue
    if (e.e === 'envio' && e.n > 0) { window.push([t, e.n]); clean += e.n; continue }
    const flood = e.e === 'pausa' && e.etapa === 'envio' || e.e === 'erro' && e.http === 420 && !/SLOWMODE/.test(e.cod)
    if (!flood || !(e.s > 0)) continue
    const hour = recent(window, t), ten = hour.filter(x => x[0] > t - 10 * MINUTE)
    // avisos repetidos do mesmo episódio não remedem a velocidade
    if (t >= s.ep && ten.length) {
      const min = Math.max(1, (t - ten[0][0]) / MINUTE)
      s.rate = clamp(Math.round(ten.reduce((a, x) => a + x[1], 0) / min), MIN, MAX)
    }
    penalize(s, hour.length, e.s, t, false)
    clean = 0
  }
  // histórico longo sem nenhuma pausa: não precisa recomeçar do começo
  if (!s.hits && clean >= 500) s.rate = 40
  return { state: s, window: recent(window, now) }
}

export function state(store, now = Date.now()) {
  const saved = json(store, 'ritmo')
  if (valid(saved)) return bounded(saved)
  const { state: s, window } = learn(json(store, 'ratelog'), now)
  put(store, 'ritmo', s)
  put(store, 'janela', window)
  return s
}

export function status(store, now = Date.now()) {
  const s = state(store, now), lim = limits(s, now), used = lastHour(store, now).length
  const rate = Math.round(Math.min(s.rate, lim.top)), cap = Math.min(s.cap, lim.capTop)
  const mode = used >= cap ? 'cheio' : used >= 0.8 * cap ? 'poupando' : now < s.calm && s.hits ? 'recuperando' : rate >= lim.top ? 'teto' : 'subindo'
  return { rate, top: Math.round(lim.top), cap, used, hits: s.hits, mode }
}

// quanto esperar, contado do início do envio de n mensagens
export function interval(store, n, now = Date.now(), r = Math.random()) {
  const { rate, cap, used } = status(store, now)
  let base = Math.max(n * MINUTE / rate, CALL_GAP)
  // perto da cota da hora, espalha o que resta em vez de parar de uma vez
  if (used >= 0.8 * cap) base = Math.max(base, HOUR / cap)
  return base * (0.75 + 0.5 * r)
}

// cota da hora esgotada: quanto falta para abrir vaga
export function room(store, now = Date.now()) {
  const { cap } = status(store, now), w = lastHour(store, now)
  return w.length < cap ? 0 : w[w.length - cap][0] + HOUR - now
}

// previsão em minutos: o ritmo por mensagem e, em envios longos, a cota de pedidos por hora
export function estimate(store, sizes, now = Date.now()) {
  const { rate, cap, used } = status(store, now)
  const free = Math.max(0, Math.floor(0.8 * cap) - used), rest = sizes.slice(free)
  const pace = list => list.reduce((a, n) => a + Math.max(n / rate, CALL_GAP / MINUTE), 0)
  return Math.max(1, Math.ceil(pace(sizes.slice(0, free)) + Math.max(pace(rest), rest.length * 60 / cap)))
}
export const duration = min => min < 60 ? `${min} ${min === 1 ? 'minuto' : 'minutos'}` : `${Math.floor(min / 60)} h` + (min % 60 ? ` ${min % 60} min` : '')

export const count = (store, n, now = Date.now()) => put(store, 'janela', [...lastHour(store, now), [now, n]])

// envio aceito: registra e, sem pausas, acelera um pouco. Devolve a mudança, se houve
export function ok(store, n, now = Date.now()) {
  const s = state(store, now)
  count(store, n, now)
  let change = null
  if (now >= s.calm) {
    s.ok += n
    if (s.ok >= STEP_MSGS) {
      const lim = limits(s, now), de = Math.round(Math.min(s.rate, lim.top))
      s.rate = Math.min(lim.top, s.rate + STEP_UP)
      s.cap = Math.min(lim.capTop, s.cap + CAP_UP)
      s.ok = 0
      if (Math.round(s.rate) > de) change = { de, para: Math.round(s.rate) }
    }
  }
  put(store, 'ritmo', s)
  return change
}

export function flood(store, seconds, now = Date.now(), severe = false) {
  const s = state(store, now), de = Math.round(s.rate)
  const changed = penalize(s, lastHour(store, now).length, seconds, now, severe)
  put(store, 'ritmo', s)
  return changed ? { de, para: Math.round(s.rate) } : null
}

// ao importar de outro aparelho vale sempre o mais cauteloso: o limite é da conta
export function adopt(store, other, now = Date.now()) {
  if (!valid(other)) return
  const s = state(store, now), o = bounded({ ...other })
  for (const k of Object.keys(RANGE)) s[k] = Math.min(s[k], o[k])
  for (const k of ['calm', 'hit', 'hits']) s[k] = Math.max(s[k], Math.min(o[k], k === 'hits' ? 1e6 : now + DAY))
  put(store, 'ritmo', s)
}
