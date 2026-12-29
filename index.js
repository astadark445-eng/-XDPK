
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import pino from 'pino'
import makeWASocket, {
  useMultiFileAuthState,
  Browsers,
  jidNormalizedUser
} from 'baileys'

import { handle } from './commands.js'

const sessions = new Map()
const pending = new Map()
const BASE = './sessions'

fs.mkdirSync(BASE, { recursive: true })

const page = `<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>DPK BOT</title>
<style>
body{background:#090204;color:white;font-family:Arial;
display:flex;justify-content:center;align-items:center;
min-height:100vh;padding:15px}
main{max-width:420px;width:100%;padding:30px;
background:#170307;border:2px solid #ff1744;
box-shadow:0 0 25px #ff1744;border-radius:15px;text-align:center}
h1{color:#ff3155;letter-spacing:10px}
input{width:90%;padding:15px;background:#100609;
color:white;border:1px solid #ff3155;border-radius:8px}
button{width:100%;padding:15px;margin-top:15px;
background:#ed123c;color:white;border:0;border-radius:8px;font-weight:bold}
#code{font-size:25px;color:#ff4264;letter-spacing:4px}
</style>
</head>
<body>
<main>
<h1>DPK</h1>
<h2>DARK PURGE KINGDOM</h2>
<p>MR DARK ASTA MIKAELSON DPK</p>
<input id="number" placeholder="+509XXXXXXXX">
<button onclick="generate()">GENERATE PAIRING CODE</button>
<h3 id="code"></h3>
<button onclick="copyCode()">COPY CODE</button>
<p id="status"></p>
</main>
<script>
let currentCode=''
async function generate(){
 const number=document.getElementById('number').value.replace(/\\D/g,'')
 const status=document.getElementById('status')
 status.textContent='Generating...'
 try{
  const r=await fetch('/api/pair',{
   method:'POST',
   headers:{'Content-Type':'application/json'},
   body:JSON.stringify({number})
  })
  const d=await r.json()
  if(!r.ok)throw Error(d.error)
  currentCode=d.code
  document.getElementById('code').textContent=d.code
  status.textContent='Pairing code ready!'
 }catch(e){status.textContent=e.message}
}
function copyCode(){
 if(!currentCode)return
 navigator.clipboard.writeText(currentCode)
 document.getElementById('status').textContent='Copied!'
}
</script>
</body>
</html>`

const server=http.createServer((req,res)=>{
 if(req.method==='GET' && req.url==='/'){
  res.writeHead(200,{'Content-Type':'text/html'})
  return res.end(page)
 }

 if(req.method==='POST' && req.url==='/api/pair'){
  let body=''
  req.on('data',c=>body+=c)
  req.on('end',async()=>{
   try{
    const {number}=JSON.parse(body)
    if(!/^[0-9]{8,15}$/.test(number))
      throw Error('Invalid international number')

    if(pending.has(number))
      throw Error('Pairing already requested. Wait.')

    if(sessions.has(number))
      throw Error('This number already has a session.')

    pending.set(number,true)
    const code=await createSession(number)
    res.writeHead(200,{'Content-Type':'application/json'})
    res.end(JSON.stringify({code}))
   }catch(e){
    res.writeHead(400,{'Content-Type':'application/json'})
    res.end(JSON.stringify({error:e.message}))
   }finally{
    pending.delete(JSON.parse(body).number)
   }
  })
  return
 }

 res.writeHead(404)
 res.end('Not found')
})

async function createSession(number){
 const dir=path.join(BASE,number)
 fs.mkdirSync(dir,{recursive:true})

 const {state,saveCreds}=await useMultiFileAuthState(dir)

 if(state.creds.registered)
   throw Error('This WhatsApp number is already connected.')

 const sock=makeWASocket({
  auth:state,
  logger:pino({level:'silent'}),
  browser:Browsers.ubuntu('Chrome')
 })

 sock.ev.on('creds.update',saveCreds)

 const code=await sock.requestPairingCode(number)

 const session={sock,state,saveCreds}
 sessions.set(number,session)

 sock.ev.on('connection.update',({connection,lastDisconnect})=>{
  if(connection==='open')
   console.log('Connected:',number)

  if(connection==='close'){
   sessions.delete(number)
   const status=lastDisconnect?.error?.output?.statusCode
   if(status!==401){
    console.log('Session closed:',number)
   }
  }
 })

 sock.ev.on('messages.upsert',async({messages,type})=>{
  if(type!=='notify')return
  for(const m of messages){
   try{await handle(sock,m,jidNormalizedUser)}
   catch(e){console.error(e)}
  }
 })

 return code
}

server.listen(process.env.PORT||3000,'0.0.0.0')
