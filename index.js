import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import pino from 'pino'
import makeWASocket, { useMultiFileAuthState, DisconnectReason, Browsers, jidNormalizedUser } from 'baileys'
import config from './config.js'
import { handle } from './commands.js'

// Small web server so Render sees an open port
http.createServer((_, res) => res.end(`${config.botName} bot is running`))
  .listen(process.env.PORT || 3000)

async function start () {
  const { state, saveCreds } = await useMultiFileAuthState(config.sessionDir)
  const sock = makeWASocket({
    auth: state,
    logger: pino({ level: 'silent' }),
    browser: Browsers.ubuntu('Chrome')
  })
  sock.ev.on('creds.update', saveCreds)

  let asked = false
  sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
    if (qr && !state.creds.registered && !asked) {
      asked = true
      try {
        const code = await sock.requestPairingCode(config.botNumber)
        console.log(`PAIRING CODE: ${code}`)
      } catch (e) { console.error('Pairing failed:', e.message) }
    }
    if (connection === 'open') console.log(`${config.botName} connected ✅`)
    if (connection === 'close') {
      const status = lastDisconnect?.error?.output?.statusCode
      if (status === DisconnectReason.loggedOut) {
        for (const f of fs.readdirSync(config.sessionDir)) {
          fs.rmSync(path.join(config.sessionDir, f), { recursive: true, force: true })
        }
      }
      console.log('Connection closed, restarting...', status)
      setTimeout(start, 5000)
    }
  })

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return
    for (const m of messages) {
      try { await handle(sock, m, jidNormalizedUser) } catch (e) { console.error(e) }
    }
  })
}

start()
