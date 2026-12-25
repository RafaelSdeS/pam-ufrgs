// node --test index.test.mjs — o worker sem rede: a Groq é simulada. (test.mjs, ao lado, chama o
// worker publicado de verdade.)
import assert from 'node:assert/strict'
import { afterEach, mock, test } from 'node:test'
import worker from './index.js'

const env = (allowed = true) => ({
  ALLOWED_ORIGIN: 'https://site.test,http://localhost:5173',
  GROQ_API_KEY: 'chave',
  RATE_LIMITER: { limit: async () => ({ success: allowed }) }
})
const send = (init, workerEnv = env()) => worker.fetch(new Request('https://worker.test', init), workerEnv)
const ask = (body, workerEnv) => send({ method: 'POST', body: JSON.stringify(body) }, workerEnv)

// Uma resposta [status, corpo] por chamada à Groq, em ordem.
const stubGroq = (...replies) => mock.method(globalThis, 'fetch', async () => {
  const [status, body] = replies.shift()
  return new Response(body, { status })
})
const answer = JSON.stringify({ choices: [{ message: { content: 'Oi' } }] })
const modelOf = call => JSON.parse(call.arguments[1].body).model

afterEach(() => mock.restoreAll())

test('only allows the origins in the list', async () => {
  const allowedFor = async Origin => (await send({ method: 'OPTIONS', headers: { Origin } })).headers.get('Access-Control-Allow-Origin')
  assert.equal(await allowedFor('http://localhost:5173'), 'http://localhost:5173')
  assert.equal(await allowedFor('https://outro.test'), 'https://site.test')
})

test('refuses an invalid or excessive request without spending the Groq quota', async () => {
  const groq = stubGroq()
  assert.equal((await send({ method: 'GET' })).status, 405)
  assert.equal((await send({ method: 'POST', body: 'lixo' })).status, 400)
  assert.equal((await ask({ question: '  ' })).status, 400)
  assert.equal((await ask({ question: 'oi' }, env(false))).status, 429)
  assert.equal(groq.mock.callCount(), 0)
})

test('sends the question, cut to 2000 characters, with the context', async () => {
  const groq = stubGroq([200, answer])
  const response = await ask({ question: 'a'.repeat(3000), context: { curso: 'ECP' } })
  assert.equal(response.status, 200)
  assert.equal((await response.json()).answer, 'Oi')
  const [system, user] = JSON.parse(groq.mock.calls[0].arguments[1].body).messages
  assert.ok(system.content.endsWith('{"curso":"ECP"}'))
  assert.equal(user.content.length, 2000)
})

test('tries the next model when one fails', async () => {
  const groq = stubGroq([429, 'limit'], [200, answer])
  const { answer: text, model } = await (await ask({ question: 'oi' })).json()
  assert.equal(text, 'Oi')
  assert.notEqual(modelOf(groq.mock.calls[0]), modelOf(groq.mock.calls[1]))
  assert.equal(model, modelOf(groq.mock.calls[1]))
})

test('tells a rate limit, with the time to wait, from any other failure', async () => {
  stubGroq([500, 'erro'], [429, 'Please try again in 6.2s.'])
  const limited = await ask({ question: 'oi' })
  assert.equal(limited.status, 429)
  assert.equal((await limited.json()).retryAfterSeconds, 7)
  mock.restoreAll()
  stubGroq([429, 'limit'], [500, 'erro'])
  assert.equal((await ask({ question: 'oi' })).status, 502)
})
