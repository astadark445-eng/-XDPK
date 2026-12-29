
import http from 'node:http'
import pino from 'pino'

import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  Browsers,
  jidNormalizedUser
} from 'baileys'

import config from './config.js'
import { handle } from './commands.js'

http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' })
  res.end('DPK BOT is running 👑')
}).listen(process.env.PORT || 3000)

let reconnecting = false

async function start() {
  const { state, saveCreds } =
    await useMultiFileAuthState(config.sessionDir)

  const sock = makeWASocket({
    auth: state,
    logger: pino({ level: 'silent' }),
    browser: Browsers.ubuntu('Chrome'),
    printQRInTerminal: false
  })

  sock.ev.on('creds.update', saveCreds)

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update

    if (qr && !state.creds.registered) {
      try {
        const number = String(config.botNumber || '')
          .replace(/\D/g, '')

        if (!number) {
          console.log('ERROR: BOT_NUMBER is missing!')
          return
        }

        const code = await sock.requestPairingCode(number)
        console.log('DPK BOT PAIRING CODE:', code)

      } catch (error) {
        console.error('PAIRING ERROR:', error.message)
      }
    }

    if (connection === 'open') {
      console.log('DPK BOT CONNECTED SUCCESSFULLY 👑')
      reconnecting = false
    }

    if (connection === 'close') {
      const status =
        lastDisconnect?.error?.output?.statusCode

      console.log('Connection closed. Status:', status)

      if (status === DisconnectReason.loggedOut) {
        console.log('WhatsApp logged out. New pairing required.')
        return
      }

      if (!reconnecting) {
        reconnecting = true

        setTimeout(() => {
          reconnecting = false
          start().catch(console.error)
        }, 10000)
      }
    }
  })

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return

    for (const message of messages) {
      try {
        await handle(sock, message, jidNormalizedUser)
      } catch (error) {
        console.error('COMMAND ERROR:', error)
      }
    }
  })
}

start().catch(console.error)
