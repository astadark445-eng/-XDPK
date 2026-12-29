
async function createSession(number) {
  const dir = path.join(BASE, number)
  fs.mkdirSync(dir, { recursive: true })

  const { state, saveCreds } =
    await useMultiFileAuthState(dir)

  if (state.creds.registered) {
    throw new Error('This number is already connected.')
  }

  const sock = makeWASocket({
    auth: state,
    logger: pino({ level: 'silent' }),
    browser: Browsers.ubuntu('Chrome')
  })

  sock.ev.on('creds.update', saveCreds)

  const session = {
    sock,
    state,
    saveCreds,
    reconnecting: false
  }

  sessions.set(number, session)

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return

    for (const message of messages) {
      try {
        await handle(sock, message, jidNormalizedUser)
      } catch (error) {
        console.error('Message error:', error)
      }
    }
  })

  const code = await new Promise((resolve, reject) => {
    let finished = false

    const timeout = setTimeout(() => {
      if (!finished) {
        finished = true
        reject(new Error('Pairing timeout. Try again.'))
      }
    }, 60000)

    sock.ev.on('connection.update', async (update) => {
      const { qr, connection, lastDisconnect } = update

      if (qr && !finished && !state.creds.registered) {
        try {
          const pairingCode =
            await sock.requestPairingCode(number)

          if (!finished) {
            finished = true
            clearTimeout(timeout)
            resolve(pairingCode)
          }
        } catch (error) {
          if (!finished) {
            finished = true
            clearTimeout(timeout)
            reject(error)
          }
        }
      }

      if (connection === 'open') {
        console.log('DPK CONNECTED:', number)
      }

      if (connection === 'close') {
        const status =
          lastDisconnect?.error?.output?.statusCode

        console.log('Session closed:', number, status)

        if (status === 515 && !session.reconnecting) {
          session.reconnecting = true
          setTimeout(async () => {
            try {
              await startSavedSession(number)
            } catch (error) {
              console.error('Reconnect error:', error)
            }
          }, 2000)
        } else if (status === 401) {
          sessions.delete(number)
        }
      }
    })
  })

  return code
}
