
import http from 'node:http'
import fs from 'node:fs'
import pino from 'pino'
import readline from 'node:readline'
import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  Browsers,
  jidNormalizedUser
} from 'baileys'

import config from './config.js'
import { handle } from './commands.js'

http.createServer((req, res) => {
  res.end('DPK BOT is running 👑')
}).listen(process.env.PORT || 3000)

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
})

function askNumber() {
  return new Promise(resolve => {
    rl.question('Enter WhatsApp number with country code: ', answer => {
      resolve(answer.replace(/\D/g, ''))
    })
  })
}

async function start() {
  const { state, saveCreds } =
    await useMultiFileAuthState(config.sessionDir)

  const sock = makeWASocket({
    auth: state,
    logger: pino({ level: 'silent' }),
    browser: Browsers.ubuntu('Chrome')
  })

  sock.ev.on('creds.update', saveCreds)

  if (!state.creds.registered) {
    const number = config.botNumber || await askNumber()

    if (!number) {
      console.log('Please provide a valid WhatsApp number.')
      return
    }

    try {
      const code = await sock.requestPairingCode(number)
      console.log('DPK BOT PAIRING CODE:', code)
    } catch (error) {
      console.error('Pairing error:', error.message)
    }
  }

  sock.ev.on('connection.update', ({ connection, lastDisconnect }) => {
    if (connection === 'open') {
      console.log('DPK BOT CONNECTED SUCCESSFULLY 👑')
    }

    if (connection === 'close') {
      const status = lastDisconnect?.error?.output?.statusCode

      if (status === DisconnectReason.loggedOut) {
        console.log('WhatsApp logged out. New pairing required.')
        return
      }

      console.log('Connection closed. Restarting...')
      setTimeout(start, 5000)
    }
  })

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return

    for (const message of messages) {
      try {
        await handle(sock, message, jidNormalizedUser)
      } catch (error) {
        console.error(error)
      }
    }
  })
}

start()
