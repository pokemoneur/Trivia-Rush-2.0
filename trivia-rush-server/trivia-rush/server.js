// Trivia Rush server: zero dependencies. HTTP + Server-Sent Events (server -> player) and POST (player -> server).
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const BANK=JSON.parse(fs.readFileSync(path.join(__dirname,'questions.json'),'utf8')),LANGS=['en','fr','es','de','pt'];
const rooms=new Map(),PORT=process.env.PORT||3000,MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json'};
const newCode=()=>{let c;do c=Array.from({length:4},()=>'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.random()*24|0]).join('');while(rooms.has(c));return c};
const send=(res,ev,d)=>res&&res.write(`event: ${ev}\ndata: ${JSON.stringify(d)}\n\n`);
function issue(room,used){if(used.size>=BANK.length)used.clear();let i;do i=Math.random()*BANK.length|0;while(used.has(i));used.add(i);
 const b=BANK[i],ix=[0,1,2,3].sort(()=>Math.random()-.5);return{text:b.q[room.li],opts:ix.map(k=>b.o[k]),ans:ix.indexOf(0)}}
const alive=r=>Object.values(r.players).filter(p=>p.lives>0);
function view(r){return{code:r.code,status:r.status,mode:r.mode,lives:r.lives,round:r.round,host:r.players[r.host].name,
 players:Object.values(r.players).map(p=>({name:p.name,lives:p.lives,score:p.score,n:p.n,done:p.done,connected:!!p.res}))}}
const push=r=>Object.values(r.players).forEach(p=>send(p.res,'state',view(r)));
const sendQ=(p,extra)=>send(p.res,'q',{text:p.cur.text,opts:p.cur.opts,...extra});
function over(r){r.status='over';const P=Object.values(r.players);
 P.sort(r.mode=='survival'?(a,b)=>b.n-a.n||a.time-b.time:(a,b)=>(b.out??1e9)-(a.out??1e9)||b.score-a.score);
 r.ranking=P.map(p=>({name:p.name,score:p.score,n:p.n,time:p.time}));push(r);Object.values(r.players).forEach(p=>send(p.res,'over',r.ranking))}
/* Beat the Clock: each player has an independent server-side clock */
function finish(r,p){if(p.done)return;p.done=1;p.time=(Math.min(Date.now(),p.deadline)-p.start)/1000;if(Object.values(r.players).every(x=>x.done))over(r);else push(r)}
function survAnswer(r,p,choice){const now=Date.now();if(p.done||!p.cur)return{err:'done'};if(now>p.deadline){finish(r,p);return{err:'time'}}if(now<p.stall)return{err:'stalled',until:p.stall};
 const ok=choice===p.cur.ans;if(ok){p.n++;p.score++;p.deadline+=15000}else p.stall=now+5000;
 p.cur=issue(r,p.used);sendQ(p,{ok,n:p.n,deadline:p.deadline,stall:p.stall});push(r);return{ok}}
/* Score Rush: synchronized rounds, 30s each, points by server-measured speed */
function nextRound(r){if(r.status!='playing')return;const A=alive(r),n=Object.keys(r.players).length;if(n>1?A.length<=1:A.length==0)return over(r);
 r.round++;r.q=issue(r,r.used);r.rs=Date.now();r.answered={};r.expect=A.map(p=>p.id);A.forEach(p=>{p.cur=r.q;sendQ(p,{round:r.round,deadline:r.rs+30000})});r.timer=setTimeout(()=>endRound(r),30500);push(r)}
function endRound(r){if(!r.rs)return;clearTimeout(r.timer);r.rs=0;alive(r).forEach(p=>{if(!r.answered[p.id]){p.lives--;if(!p.lives)p.out=r.round}});
 Object.values(r.players).forEach(p=>send(p.res,'round',{round:r.round,correct:r.q.opts[r.q.ans]}));push(r);setTimeout(()=>nextRound(r),3000)}
function ptsAnswer(r,p,choice){if(!r.rs||p.lives<=0||r.answered[p.id])return{err:'closed'};const left=30-(Date.now()-r.rs)/1000;if(left<0)return{err:'time'};
 const ok=choice===r.q.ans,gain=ok?(left>=21?3:left>=11?2:1):0;r.answered[p.id]=1;if(ok)p.score+=gain;else{p.lives--;if(!p.lives)p.out=r.round}
 if(r.expect.every(id=>r.answered[id]))endRound(r);return{ok,gain}}
const body=req=>new Promise(res=>{let d='';req.on('data',c=>d+=c);req.on('end',()=>{try{res(d?JSON.parse(d):{})}catch{res({})}})});
const json=(res,c,o)=>{res.writeHead(c,{'content-type':'application/json'});res.end(JSON.stringify(o))};
const clean=s=>String(s||'Player').replace(/[<>]/g,'').slice(0,16)||'Player';
function addPlayer(r,name){const id=crypto.randomBytes(8).toString('hex');r.players[id]={id,name:clean(name),lives:r.lives,score:0,n:0,used:new Set(),done:0,res:null};return id}
const server=http.createServer(async(req,res)=>{const u=new URL(req.url,'http://x'),q=u.searchParams;
 if(u.pathname=='/api/events'){const r=rooms.get(q.get('code')),p=r&&r.players[q.get('pid')];if(!p)return json(res,404,{err:'no room'});
  res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-cache',connection:'keep-alive'});p.res=res;push(r);
  req.on('close',()=>{p.res=null;push(r)});return}
 if(req.method=='POST'&&u.pathname.startsWith('/api/')){const b=await body(req),r=rooms.get(String(b.code||'').toUpperCase()),p=r&&r.players[b.pid];
  if(u.pathname=='/api/create'){if(!['survival','points'].includes(b.mode))return json(res,400,{err:'mode not available yet (board is next)'});
   const c=newCode(),room={code:c,mode:b.mode,lives:Math.min(5,Math.max(3,+b.lives||3)),li:Math.max(0,LANGS.indexOf(b.lang)),status:'lobby',players:{},used:new Set(),round:0};
   rooms.set(c,room);room.host=addPlayer(room,b.name);setTimeout(()=>rooms.delete(c),4*3600e3);return json(res,200,{code:c,pid:room.host})}
  if(!r)return json(res,404,{err:'no room'});
  if(u.pathname=='/api/join'){if(r.status!='lobby'||Object.keys(r.players).length>=10)return json(res,409,{err:'room closed or full'});const pid=addPlayer(r,b.name);push(r);return json(res,200,{code:r.code,pid})}
  if(!p)return json(res,403,{err:'bad player'});
  if(u.pathname=='/api/start'){if(b.pid!=r.host||r.status!='lobby')return json(res,403,{err:'host only'});r.status='playing';
   if(r.mode=='survival')Object.values(r.players).forEach(x=>{x.start=Date.now();x.deadline=x.start+90000;x.stall=0;x.cur=issue(r,x.used);sendQ(x,{deadline:x.deadline})});else nextRound(r);
   push(r);return json(res,200,{ok:1})}
  if(u.pathname=='/api/answer'&&r.status=='playing')return json(res,200,(r.mode=='survival'?survAnswer:ptsAnswer)(r,p,+b.choice));
  return json(res,400,{err:'bad request'})}
 const f=path.normalize(path.join(__dirname,'public',u.pathname=='/'?'index.html':u.pathname));
 if(!f.startsWith(path.join(__dirname,'public'))||!fs.existsSync(f)||fs.statSync(f).isDirectory()){res.writeHead(404);return res.end('Not found')}
 res.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(res)});
setInterval(()=>rooms.forEach(r=>{if(r.status=='playing'&&r.mode=='survival')Object.values(r.players).forEach(p=>{if(!p.done&&Date.now()>p.deadline)finish(r,p)})}),1000);
server.listen(PORT,()=>console.log('Trivia Rush on :'+PORT));
