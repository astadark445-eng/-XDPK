import fs from 'node:fs'
import config from './config.js'

const photo = fs.readFileSync(new URL('./bot.jpg', import.meta.url))
const started = Date.now()

const uptime = () => {
  const s = Math.floor((Date.now() - started) / 1000)
  return `${Math.floor(s / 3600)}h ${Math.floor(s / 60) % 60}m ${s % 60}s`
}

const menu = p => `╭───〔 *${config.botName} MD BOT* 〕
│ Creator: ${config.creator}
│ Admin: +${config.adminNumber}
│ Prefix: ${p}
│ Uptime: ${uptime()}
╰──────────

*GENERAL*
${p}menu  ${p}ping  ${p}alive
${p}owner  ${p}info  ${p}runtime

*GROUP (admins only)*
${p}tagall [message]
${p}hidetag [message]
${p}kick @user
${p}add 509XXXXXXXX
${p}promote @user
${p}demote @user
${p}open  ${p}close  ${p}link

*OWNER*
${p}setpp

_One clan, one family, one domination_`

export async function handle (sock, m, normalize) {
  if (!m.message) return
  const chat = m.key.remoteJid
  const msg = m.message.ephemeralMessage?.message || m.message
  const text = msg.conversation || msg.extendedTextMessage?.text || ''
  if (!text.startsWith(config.prefix)) return
  const [cmd, ...args] = text.slice(config.prefix.length).trim().split(/\s+/)
  const body = args.join(' ')
  const reply = t => sock.sendMessage(chat, { text: t }, { quoted: m })
  const card = t => sock.sendMessage(chat, { image: photo, caption: t }, { quoted: m })

  const isGroup = chat.endsWith('@g.us')
  const senderIds = [m.key.participant, m.key.participantAlt,
    isGroup ? null : chat, isGroup ? null : m.key.remoteJidAlt]
    .filter(Boolean).map(normalize)
  const isOwner = m.key.fromMe || senderIds.includes(`${config.adminNumber}@s.whatsapp.net`)

  switch (cmd.toLowerCase()) {
    case 'menu': case 'help': return card(menu(config.prefix))
    case 'alive': return card(`*${config.botName}* is online ✅\nUptime: ${uptime()}`)
    case 'ping': {
      const t = Date.now()
      await reply('Testing...')
      return reply(`Pong! ${Date.now() - t} ms`)
    }
    case 'runtime': return reply(`Uptime: ${uptime()}`)
    case 'owner': return reply(`*Creator:* ${config.creator}\n*Admin:* wa.me/${config.adminNumber}`)
    case 'info': return card(`*Name:* ${config.botName}\n*Type:* Multi-Device\n*Creator:* ${config.creator}\n*Clan:* DPK (Dark Purge Kingdom)`)
    case 'setpp':
      if (!isOwner) return reply('Owner only.')
      await sock.updateProfilePicture(normalize(sock.user.id), photo)
      return reply('Profile picture updated ✅')
  }

  const groupCommands = ['tagall', 'hidetag', 'kick', 'add', 'promote', 'demote', 'open', 'close', 'link']
  const command = cmd.toLowerCase()
  if (!groupCommands.includes(command)) return
  if (!isGroup) return reply('This command works in groups only.')

  const { participants } = await sock.groupMetadata(chat)
  const find = ids => participants.find(p =>
    [p.id, p.lid, p.phoneNumber].filter(Boolean).map(normalize).some(j => ids.includes(j)))
  if (!isOwner && !find(senderIds)?.admin) return reply('Admins only.')

  const members = participants.map(p => p.id)
  if (command === 'tagall') {
    const list = members.map(j => `@${j.split('@')[0]}`).join('\n')
    return sock.sendMessage(chat, { text: `${body || 'Attention everyone!'}\n\n${list}`, mentions: members })
  }
  if (command === 'hidetag') return sock.sendMessage(chat, { text: body || 'Attention!', mentions: members })

  const botIds = [sock.user.id, sock.user.lid].filter(Boolean).map(normalize)
  if (!find(botIds)?.admin) return reply('Make me a group admin first.')

  if (command === 'open' || command === 'close') {
    await sock.groupSettingUpdate(chat, command === 'open' ? 'not_announcement' : 'announcement')
    return reply(`Group ${command === 'open' ? 'opened' : 'closed'} ✅`)
  }
  if (command === 'link') return reply(`https://chat.whatsapp.com/${await sock.groupInviteCode(chat)}`)

  const ctx = msg.extendedTextMessage?.contextInfo
  const number = args.join('').replace(/\D/g, '')
  const target = command === 'add'
    ? number && `${number}@s.whatsapp.net`
    : ctx?.mentionedJid?.[0] || ctx?.participant
  if (!target) return reply(command === 'add' ? 'Give a number with country code.' : 'Tag or reply to a user.')

  const action = { kick: 'remove', add: 'add', promote: 'promote', demote: 'demote' }[command]
  const [result] = await sock.groupParticipantsUpdate(chat, [target], action)
  return reply(result?.status === '200' ? `${command} done ✅` : `Could not ${command} (code ${result?.status}).`)
}
