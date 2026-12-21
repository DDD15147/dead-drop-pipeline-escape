import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { chromium } from 'playwright-core';
const root=path.resolve('dist'); const out=path.resolve('test-artifacts'); const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
const server=http.createServer((req,res)=>{const p=decodeURIComponent((req.url||'/').split('?')[0]);const f=path.join(root,p==='/'?'index.html':p);fs.readFile(f,(e,d)=>{if(e){res.writeHead(404);res.end();return;}res.writeHead(200,{'Content-Type':mime[path.extname(f)]||'application/octet-stream'});res.end(d);});}); await new Promise(r=>server.listen(4176,'127.0.0.1',r));
const browser=await chromium.launch({executablePath:'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-gpu-sandbox']});
const ctx=await browser.newContext({viewport:{width:844,height:390},isMobile:true,hasTouch:true}); const page=await ctx.newPage(); const errors=[]; page.on('pageerror',e=>errors.push(e.message));
await page.goto('http://127.0.0.1:4176/?touch=1',{waitUntil:'load'}); await page.waitForFunction(()=>window.__DEAD_DROP__&&document.getElementById('boot-loading').classList.contains('done')); await page.locator('#btn-start').tap(); await page.waitForTimeout(500);
const stage=async(x,z,yaw,pitch,file)=>{ await page.evaluate(([x,z,yaw,pitch])=>{const g=window.__DEAD_DROP__;for(const e of g.pool){e.active=false;e.group.visible=false;}g.raycastTargets=[];g.spawnTimers={north:999,south:999};g.debugTeleport(x,z,yaw,pitch);},[x,z,yaw,pitch]); await page.waitForTimeout(550); await page.screenshot({path:path.join(out,file)}); };
await stage(-32,-57.2,Math.PI,-0.08,'30-cp1-pickup-mobile.png');
await stage(33,61.3,0,-0.08,'31-cp2-locked-mobile.png');
// Play through first two checkpoints to see CP2 active.
await page.evaluate(()=>{const g=window.__DEAD_DROP__;g.debugTeleport(-32,-52,Math.PI,0);}); await page.waitForTimeout(220);
await stage(33,61.3,0,-0.08,'32-cp2-pickup-mobile.png');
// CP3 active
await page.evaluate(()=>{const g=window.__DEAD_DROP__;g.debugTeleport(33,56,Math.PI,0);}); await page.waitForTimeout(220);
await stage(36,-55.4,Math.PI,-0.08,'33-cp3-pickup-mobile.png');
console.log(JSON.stringify({errors, objective: await page.evaluate(()=>window.__DEAD_DROP__.objectiveIndex)})); await browser.close(); server.close();
