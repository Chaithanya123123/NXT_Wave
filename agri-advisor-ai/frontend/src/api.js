const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '')

// A live answer can take a while, but a request must never hang forever.
const ASK_TIMEOUT_MS = 180000

async function request(path, options) {
  try {
    return await fetch(`${API_BASE}${path}`, options)
  } catch (err) {
    if (err?.name === 'AbortError') throw err
    throw new Error('Cannot reach the server. Check your connection and try again.')
  }
}

async function errorText(res) {
  const body = await res.text()
  try {
    const data = JSON.parse(body)
    return data.error || (typeof data.detail === 'string' ? data.detail : body)
  } catch {
    return body || `HTTP ${res.status}`
  }
}

export async function fetchHealth() {
  const r = await request('/health')
  if (!r.ok) throw new Error(`health ${r.status}`)
  return r.json()
}

/**
 * POST /ask/stream — NDJSON stream.
 * onTrace(line) is called as the agent works; resolves with the final result.
 */
export async function streamAsk(payload, { onTrace, signal } = {}) {
  const controller = new AbortController()
  if (signal) signal.addEventListener('abort', () => controller.abort(), { once: true })
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, ASK_TIMEOUT_MS)
  try {
    return await readAnswer(payload, controller.signal, onTrace)
  } catch (err) {
    if (timedOut) throw new Error('The answer took too long. Please try again.')
    throw err
  } finally {
    clearTimeout(timer)
  }
}

async function readAnswer(payload, signal, onTrace) {
  const res = await request('/ask/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  })
  if (!res.ok) throw new Error(await errorText(res))
  if (!res.body) throw new Error('streaming not supported by browser')

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let result = null

  for (;;) {
    const { done, value } = await reader.read()
    buffer += done ? decoder.decode() : decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    // Keep an incomplete last line for the next chunk, but process it when the stream ends.
    buffer = done ? '' : lines.pop()
    for (const line of lines) {
      if (!line.trim()) continue
      let event
      try {
        event = JSON.parse(line)
      } catch {
        continue
      }
      if (event.type === 'trace') onTrace?.(event.line)
      else if (event.type === 'done') result = event.result
      else if (event.type === 'error') throw new Error(event.error || 'stream failed')
    }
    if (done) break
  }
  return result
}

export async function transcribeAudio(blob, langHint) {
  const form = new FormData()
  const ext = (blob.type.split(';')[0].split('/')[1] || 'webm').replace('x-', '')
  form.append('audio', blob, `recording.${ext}`)
  const qs = langHint && langHint !== 'auto' ? `?lang_hint=${encodeURIComponent(langHint)}` : ''
  const r = await request(`/transcribe${qs}`, { method: 'POST', body: form })
  if (!r.ok) throw new Error(await errorText(r))
  return (await r.json()).transcript || ''
}

export async function fetchTts(text, langCode) {
  const r = await request('/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, lang_code: langCode || 'en' }),
  })
  if (!r.ok) throw new Error(`tts ${r.status}`)
  return r.blob()
}
