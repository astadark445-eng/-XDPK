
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

let sock
let authState
let lastRequest = 0

const page = `<!DOCTYPE html>
<html lang="en">
<head>
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>DPK BOT</title>
<style>
*{box-sizing:border-box}
body{
 margin:0;min-height:100vh;background:#090204;
 color:white;font-family:Arial,sans-serif;
 display:flex;align-items:center;justify-content:center;
 padding:20px;
}
.container{
 width:100%;max-width:430px;padding:30px 22px;
 background:linear-gradient(145deg,#260009,#080808);
 border:2px solid #ff163d;
 box-shadow:0 0 25px #ff002b;
 border-radius:15px;text-align:center;
}
h1{color:#ff3155;letter-spacing:8px}
h2{letter-spacing:2px}
p{color:#ff9baa}
input{
 width:100%;padding:17px;margin:15px 0;
 background:#16070a;color:white;
 border:1px solid #ff3155;border-radius:8px;
 font-size:17px;outline:none;
}
button{
 width:100%;padding:16px;margin-top:12px;
 border:0;border-radius:8px;
 background:#ed123c;color:white;
 font-weight:bold;font-size:15px;
}
.copy{background:#292929;border:1px solid #ff3155}
#result{
 margin-top:22px;padding:18px;
 border:1px solid #ff3155;border-radius:8px;
 display:none;
}
#code{font-size:25px;letter-spacing:4px;color:#ff4264}
footer{font-size:11px;color:#b77b86;margin-top:25px}
</style>
</head>
<body>
<div class="container">
<h1>DPK</h1>
<h2> DARK PURGE KINGDOM </h2>
<p>WELCOME TO DPK BOT 👑</p>
<p>MR DARK ASTA MIKAELSON DPK</p>

<input id="number" type="tel"
placeholder="+509XXXXXXXX"
autocomplete="tel">

<button onclick="generate()">GENERATE PAIRING CODE</button>

<div id="result">
<p>YOUR PAIRING CODE</p>
<div id="code"></div>
<button class="copy" onclick="copyCode()">COPY CODE</button>
</div>

<p id="status"></p>
<footer>ONE CLAN • ONE FAMILY<br>DPK BOT © 2026</footer>
</div>

<script>
async function generate(){
 const number=document.getElementById('number').value.replace(/\\D/g,'');
 const status=document.getElementById('status');
 const result=document.getElementById('result');

 if(number.length<8 || number.length>15){
  status.textContent='Enter a valid WhatsApp number.';
  return;
 }

 status.textContent='Requesting pairing code...';
 result.style.display='none';

 try{
  const response=await fetch('/api/pair',{
   method:'POST',
   headers:{'Content-Type':'application/json'},
   body:JSON.stringify({number})
  });

  const data=await response.json();
  if(!response.ok) throw new Error(data.error);

  document.getElementById('code').textContent=data.code;
  result.style.display='block';
  status.textContent='Code generated successfully!';
 }catch(error){
  status.textContent=error.message || 'Request failed.';
 }
}

async function copyCode(){
 const code=document.getElementById('code').textContent;
 await navigator.clipboard.writeText(code);
 document.getElementById('status').textContent='Code copied!';
}
</script>
</body>
</html>`

const server = http.createServer(async (req,res) => {
 res.setHeader('Access-Control-Allow-Origin','*')

 if(req.method==='GET' && req.url==='/'){
  res.writeHead(200,{'Content-Type':'text/html'});
  return res.end(page);
 }

 if(req.method==='POST' && req.url==='/api/pair'){
  let body=''
  req.on('data',chunk=>body+=chunk)

  req.on('end',async()=>{
   try{
    const {number}=JSON.parse(body)
    if(!/^[0-9]{8,15}$/.test(number)){
     throw new Error('Invalid phone number')
    }

    if(!sock || !authState){
     throw new Error('Bot is starting. Try again shortly.')
    }

    if(authState.creds.registered){
     throw new Error('Bot is already connected.')
    }

    if(Date.now()-lastRequest<30000){
     throw new Error('Wait 30 seconds before trying again.')
    }

    lastRequest=Date.now()
    const code=await sock.requestPairingCode(number)

    res.writeHead(200,{'Content-Type':'application/json'})
    res.end(JSON.stringify({code}))
   }catch(error){
    res.writeHead(400,{'Content-Type':'application/json'})
    res.end(JSON.stringify({error:error.message}))
   }
  })
  return
 }

 res.writeHead(404)
 res.end('Not found')
})

server.listen(process.env.PORT || 3000,'0.0.0.0')

async function start(){
 const {state,saveCreds}=await useMultiFileAuthState(config.sessionDir)
 authState=state

 sock=makeWASocket({
  auth:state,
  logger:pino({level:'silent'}),
  browser:Browsers.ubuntu('Chrome')
 })

 sock.ev.on('creds.update',saveCreds)

 sock.ev.on('connection.update',({connection,lastDisconnect})=>{
  if(connection==='open'){
   console.log('DPK BOT CONNECTED 👑')
  }

  if(connection==='close'){
   const status=lastDisconnect?.error?.output?.statusCode
   sock=null

   if(status===DisconnectReason.loggedOut){
    console.log('WhatsApp logged out. New pairing required.')
    return
   }

   console.log('Connection closed. Restarting...')
   setTimeout(start,5000)
  }
 })

 sock.ev.on('messages.upsert',async({messages,type})=>{
  if(type!=='notify') return

  for(const message of messages){
   try{
    await handle(sock,message,jidNormalizedUser)
   }catch(error){
    console.error(error)
   }
  }
 })
}

start()
