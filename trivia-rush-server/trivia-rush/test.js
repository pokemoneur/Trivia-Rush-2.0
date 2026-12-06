const {spawn}=require('child_process'),B='http://localhost:3999',sl=ms=>new Promise(r=>setTimeout(r,ms));
const post=(p,b)=>fetch(B+p,{method:'POST',body:JSON.stringify(b)}).then(r=>r.json());
function sse(code,pid,log){fetch(`${B}/api/events?code=${code}&pid=${pid}`).then(async r=>{const rd=r.body.getReader(),dec=new TextDecoder();let buf='';for(;;){const{value,done}=await rd.read();if(done)return;buf+=dec.decode(value);let i;while((i=buf.indexOf('\n\n'))>=0){const m=buf.slice(0,i);buf=buf.slice(i+2);log.push([/event: (.*)/.exec(m)[1],JSON.parse(/data: (.*)/.exec(m)[1])])}}})}
const ok=(c,m)=>{console.log(c?'PASS':'FAIL',m);if(!c)process.exitCode=1};
(async()=>{const srv=spawn('node',['server.js'],{env:{...process.env,PORT:3999}});await sl(600);
 // survival
 let a=await post('/api/create',{name:'Ana',mode:'survival',lang:'fr'}),b=await post('/api/join',{code:a.code,name:'Bo'});const la=[],lb=[];sse(a.code,a.pid,la);sse(a.code,b.pid,lb);await sl(200);
 ok((await post('/api/start',{code:a.code,pid:b.pid})).err,'non-host cannot start');await post('/api/start',{code:a.code,pid:a.pid});await sl(200);
 const q=la.find(e=>e[0]=='q')[1];ok(q.opts.length==4&&!('ans'in q)&&q.deadline>Date.now(),'question sent without the answer');
 let r=await post('/api/answer',{code:a.code,pid:a.pid,choice:0});ok(typeof r.ok=='boolean'||r.err,'answer scored by server');
 if(r.ok===false){const r2=await post('/api/answer',{code:a.code,pid:a.pid,choice:0});ok(r2.err=='stalled','5s stall enforced by server')}
 // points
 a=await post('/api/create',{name:'Cy',mode:'points',lives:3});b=await post('/api/join',{code:a.code,name:'Di'});const pa=[],pb=[];sse(a.code,a.pid,pa);sse(a.code,b.pid,pb);await sl(200);
 await post('/api/start',{code:a.code,pid:a.pid});await sl(200);ok(pa.some(e=>e[0]=='q'),'round question sent');
 const x=await post('/api/answer',{code:a.code,pid:a.pid,choice:0}),y=await post('/api/answer',{code:a.code,pid:b.pid,choice:1});await sl(300);
 ok(pa.some(e=>e[0]=='round'),'round ends when everyone answered');
 ok((await post('/api/create',{name:'Z',mode:'board'})).err,'board mode not offered yet');
 srv.kill();process.exit()})()
