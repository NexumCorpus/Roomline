'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {planOnboarding,inspectManifest,isolatedInstall}=require('./operator-onboard.cjs');
const {PacketSession}=require('./packet-simulation.cjs');
const ready={windows:true,node24:true,npm:true,dotnet10:true},cached={npm:true,nuget:true},sha=x=>crypto.createHash('sha256').update(x).digest('hex');
function fixture(fn){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'roomline-onboard-fixture-')),source=path.join(dir,'source'),target=path.join(dir,'target');fs.mkdirSync(source);
 const entries={'LICENSE':'fixture','package.json':'{}','transport-windows/build.ps1':'# inert fixture','transport-windows/package-lock.json':'{}','transport-windows/adapter/packages.lock.json':'{}'};
 for(const [rel,bytes] of Object.entries(entries)){const p=path.join(source,...rel.split('/'));fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,bytes);}
 const sums=Object.entries(entries).map(([r,b])=>sha(b)+'  '+r).join('\n')+'\n';fs.writeFileSync(path.join(source,'SHA256SUMS'),sums);
 function build(stage){for(const [r,b] of Object.entries({'transport-windows/node_modules/fixture/index.js':'inert','transport-windows/adapter/bin/Release/net10.0/Roomline.Pcm.exe':'inert-not-executable'})){const p=path.join(stage,...r.split('/'));fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,b);}return {ok:true};}
 try{return fn({dir,source,target,trust:sha(sums),build});}finally{const real=fs.realpathSync(dir);if(path.dirname(real)===fs.realpathSync(os.tmpdir())&&path.basename(real).startsWith('roomline-onboard-fixture-'))fs.rmSync(real,{recursive:true,force:true});}
}
test('cold-start plan gives blocked prerequisites and operator-only steps; no fake registration',()=>{
 const p=planOnboarding();assert.equal(p.schema,'roomline.onboarding-plan.v1');assert.equal(p.canInstallOffline,false);assert.equal(p.state,'prerequisites-required');for(const k of ['nativeRegistration','nativeCallVerified','routesVerified','mediaEffects','permissionEffects','networkRequested','credentialAcquisition'])assert.equal(p[k],false);
 assert(p.steps.some(x=>x.id==='node-24'&&x.status==='blocked'));assert(p.steps.some(x=>x.id==='virtual-audio-driver'&&x.status==='operator-required'));
});
test('ready plan still requires operator routing and consent; unknown profile blocked',()=>{
 const p=planOnboarding({integrity:true,manifestTrusted:true,runtime:ready,cache:cached,target:{state:'new'}});assert(p.canInstallOffline);assert.equal(p.routesVerified,false);assert(p.steps.some(x=>x.id==='native-call'&&x.status==='operator-required'));
 assert(!planOnboarding({integrity:true,manifestTrusted:true,runtime:ready,cache:cached,target:{state:'new'},transportProfile:'public-group'}).canInstallOffline);
});
test('internal manifest match is not external trust; wrong digest and altered source refuse',()=>fixture(({source,trust})=>{
 assert(inspectManifest(source).ok);assert.equal(inspectManifest(source).manifestTrusted,false);assert.equal(inspectManifest(source,trust).manifestTrusted,true);assert.equal(inspectManifest(source,'0'.repeat(64)).code,'trusted-digest-mismatch');
 fs.writeFileSync(path.join(source,'LICENSE'),'altered');assert(!inspectManifest(source,trust).ok);
}));
test('manifest path traversal and untrusted install never write target',()=>fixture(({source,target,trust})=>{
 let calls=0;const a=isolatedInstall({source,target},{runtime:ready,cache:cached,build:()=>{calls++;return {ok:true}}});assert.equal(a.state,'refused-no-write');assert.equal(calls,0);assert(!fs.existsSync(target));
 fs.appendFileSync(path.join(source,'SHA256SUMS'),'0'.repeat(64)+'  ../untrusted.txt\n');assert(!inspectManifest(source).ok);assert(!inspectManifest(source,trust).ok);
}));
test('simulated offline build failure rolls back isolated stage and preserves source',()=>fixture(({dir,source,target,trust})=>{
 const before=fs.readFileSync(path.join(source,'LICENSE'),'utf8');const a=isolatedInstall({source,target,trust},{runtime:ready,cache:cached,build:()=>({ok:false,code:'fixture-build-failed'})});assert.equal(a.state,'fixture-build-failed');assert.equal(a.rolledBack,true);assert(!fs.existsSync(target));assert.equal(fs.readFileSync(path.join(source,'LICENSE'),'utf8'),before);assert(!fs.readdirSync(dir).some(x=>x.startsWith('.roomline-stage-')));
}));
test('fresh install copies listed source only; reuses matching artifacts; refuses tampering',()=>fixture(({source,target,trust,build})=>{
 fs.writeFileSync(path.join(source,'unlisted.txt'),'never copied');let calls=0;const run=()=>isolatedInstall({source,target,trust},{runtime:ready,cache:cached,build:(stage)=>{calls++;return build(stage);}});
 const a=run();assert.equal(a.state,'offline-build-installed');assert.equal(calls,1);assert(!fs.existsSync(path.join(target,'unlisted.txt')));assert.equal(a.liveQualification,false);
 const b=run();assert.equal(b.state,'reused-existing-bytes');assert.equal(b.changed,false);assert.equal(calls,1);
 fs.writeFileSync(path.join(target,'transport-windows','node_modules','fixture','index.js'),'tampered');const c=run();assert.equal(c.state,'refused-no-write');assert.equal(calls,1);
}));
test('occupied target and staged source changes are refused without overwrite',()=>fixture(({source,target,trust,build})=>{
 fs.mkdirSync(target);fs.writeFileSync(path.join(target,'sentinel.txt'),'keep');const x=isolatedInstall({source,target,trust},{runtime:ready,cache:cached,build});assert.equal(x.state,'refused-no-write');assert.equal(fs.readFileSync(path.join(target,'sentinel.txt'),'utf8'),'keep');
 const other=target+'-fresh';const y=isolatedInstall({source,target:other,trust},{runtime:ready,cache:cached,build:stage=>{build(stage);fs.writeFileSync(path.join(stage,'LICENSE'),'changed');return {ok:true};}});assert.equal(y.state,'staged-source-changed');assert(y.rolledBack);assert(!fs.existsSync(other));
}));
test('abstract packet session admits exact labels only, drops age/overflow and revokes on roster',()=>{
 let now=0;const s=new PacketSession({clock:()=>now,queueLimit:2});
 const arm={room:'fixture-private-room',roster:['fixture-owner'],operatorAttestsNativeCall:true,operatorAttestsDedicatedRoutes:true,consent:true};
 assert(s.arm(arm));assert(s.join({...arm,roster:['fixture-owner','fixture-bot']}));
 const packet={epoch:s.epoch,direction:'in',source:'fixture-owner',route:'bridge-render',label:'one'};
 assert(!s.enqueue({...packet,source:'unknown'}));assert(!s.enqueue({...packet,epoch:s.epoch+1}));assert(s.enqueue(packet));assert(s.enqueue({...packet,label:'two'}));assert(s.enqueue({...packet,label:'three'}));assert.equal(s.snapshot().drops,1);assert.equal(s.take('in'),'two');now=161;assert.equal(s.take('in'),null);assert.equal(s.snapshot().stale,1);
 assert(!s.observe({room:arm.room,roster:['fixture-owner','fixture-bot','guest'],operatorAttestationStillValid:true,consent:true,transportReady:true}));assert.equal(s.snapshot().queued,0);assert.equal(s.snapshot().routesVerified,false);assert(!s.arm(arm));
});
test('startup delay does not extend abstract expiry and invalid attestation denies',()=>{
 let now=0;const s=new PacketSession({clock:()=>now,ttlMs:100});
 const a={room:'fixture-private-room',roster:['fixture-owner'],operatorAttestsNativeCall:true,operatorAttestsDedicatedRoutes:true,consent:true};
 assert(s.arm(a));now=90;assert(s.join({...a,roster:['fixture-owner','fixture-bot']}));now=100;assert.equal(s.take('in'),null);assert.equal(s.snapshot().reason,'expiry');now=1;assert.equal(s.take('in'),null);assert.equal(s.snapshot().reason,'expiry');
 const no=new PacketSession({clock:()=>0});assert(!no.arm({...a,operatorAttestsNativeCall:false}));assert.equal(no.snapshot().state,'closed');
});

test('timeout leaves an identified unpromoted stage for safe manual recovery',()=>fixture(({dir,source,target,trust})=>{
 const a=isolatedInstall({source,target,trust},{runtime:ready,cache:cached,build:()=>({ok:false,code:'offline-build-timeout'})});
 assert.equal(a.state,'offline-build-timeout');assert.equal(a.rolledBack,false);assert.equal(a.stageRetained,true);assert(a.stageName.startsWith('.roomline-stage-'));assert(fs.existsSync(path.join(dir,a.stageName)));assert(!fs.existsSync(target));
}));
test('matching install can be reused even if install-time caches are gone; readiness still blocked',()=>{
 const p=planOnboarding({integrity:true,manifestTrusted:true,runtime:ready,cache:{npm:false,nuget:false},target:{state:'reusable'}});
 assert(p.canReuseWithoutBuild);assert(!p.canInstallOffline);assert(p.steps.some(x=>x.id==='cached-npm'&&x.status==='blocked'));assert.equal(p.prerequisitesIndependentlyVerified,false);
});
test('abstract duplex labels coexist without converting or displacing the opposite direction',()=>{
 let now=0;const s=new PacketSession({clock:()=>now});assert(s.arm({room:'fixture-private-room',roster:['fixture-owner'],operatorAttestsNativeCall:true,operatorAttestsDedicatedRoutes:true,consent:true}));assert(s.join({room:'fixture-private-room',roster:['fixture-owner','fixture-bot']}));
 assert(s.enqueue({epoch:s.epoch,direction:'out',source:'attested-native-output',route:'bridge-capture',label:'reply'}));assert(s.enqueue({epoch:s.epoch,direction:'in',source:'fixture-owner',route:'bridge-render',label:'question'}));assert.equal(s.take('in'),'question');assert.equal(s.take('out'),'reply');s.close('revoke');assert.equal(s.take('in'),null);assert.equal(s.snapshot().mediaTransmitted,false);
});
