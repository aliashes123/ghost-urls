const { chromium } = require('playwright');const http=require('http'),fs=require('fs'),path=require('path');
const srv=http.createServer((q,r)=>{const f=path.join(__dirname,decodeURIComponent(q.url.split('?')[0])==='/'?'index.html':decodeURIComponent(q.url.split('?')[0]));fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'content-type':f.endsWith('.html')?'text/html':f.endsWith('.png')?'image/png':'text/plain'});r.end(d)})}).listen(8765);
(async()=>{const b=await chromium.launch();const c=await b.newContext({viewport:{width:1280,height:720},recordVideo:{dir:__dirname+'/vid',size:{width:1280,height:720}}});
const p=await c.newPage();await p.goto('http://localhost:8765/');await p.waitForFunction(()=>window.__done,null,{timeout:180000});
const v=p.video();await c.close();fs.renameSync(await v.path(),__dirname+'/demo.webm');await b.close();srv.close();})();
