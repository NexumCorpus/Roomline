'use strict';
// Roomline durable workroom. Node built-ins only. No network, private content,
// arbitrary artifact paths, process execution or native account access.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {canonical}=require('./canonical.cjs');
const {replaceFileBounded}=require('./atomic_replace.cjs');
const WK=['proposal','artifact_ref','result','decision','correction','supersession','handoff','handoff_accept'];
const CK=['revoke_actor','narrow_actor'];
const KINDS=[...WK,...CK], SCOPES=['public','private-owner'];
const MAX_EVENTS=512, MAX_RECORD=32768, MAX_CONFIG=65536, MAX_PENDING=16, FRESH=30000;
const tok=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{8,128}$/.test(x),hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),tm=x=>Number.isSafeInteger(x)&&x>0;
const exact=(o,keys)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const unique=(a,allowed,max=32)=>Array.isArray(a)&&a.length<=max&&new Set(a).size===a.length&&a.every(x=>allowed.includes(x));
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');const digest=o=>sha(canonical(o));const clone=o=>JSON.parse(JSON.stringify(o));
class LedgerError extends Error{constructor(code){super(code);this.code=code;}}
function fail(code){throw new LedgerError(code);}function ensure(x,code){if(!x)fail(code);}
function normalizeConfig(c){
 ensure(exact(c,['workroomId','ownerActor','actors'])&&tok(c.workroomId)&&tok(c.ownerActor)&&Array.isArray(c.actors)&&c.actors.length>0&&c.actors.length<=32,'invalid_config');
 const actors=c.actors.map(a=>{ensure(exact(a,['actorId','keyId','publicKey','role','writeKinds','writeScopes','readScopes'])&&tok(a.actorId)&&tok(a.keyId)&&typeof a.publicKey==='string'&&a.publicKey.length<=2048&&a.publicKey.startsWith('-----BEGIN PUBLIC KEY-----')&&a.publicKey.trim().endsWith('-----END PUBLIC KEY-----')&&!a.publicKey.includes('PRIVATE KEY')&&['owner','dot','reviewer'].includes(a.role)&&unique(a.writeKinds,KINDS)&&unique(a.writeScopes,SCOPES)&&unique(a.readScopes,SCOPES),'invalid_actor');let publicKey;try{const k=crypto.createPublicKey(a.publicKey);ensure(k.asymmetricKeyType==='ed25519','wrong_key_type');publicKey=k.export({type:'spki',format:'pem'}).toString();}catch{fail('invalid_public_key');}ensure(a.role==='owner'?a.actorId===c.ownerActor:!a.writeKinds.some(k=>['decision',...CK].includes(k)),'role_scope_conflict');return {actorId:a.actorId,keyId:a.keyId,publicKey,role:a.role,writeKinds:[...a.writeKinds].sort(),writeScopes:[...a.writeScopes].sort(),readScopes:[...a.readScopes].sort()};}).sort((a,b)=>a.actorId<b.actorId?-1:a.actorId>b.actorId?1:0);
 ensure(new Set(actors.map(a=>a.actorId)).size===actors.length&&new Set(actors.map(a=>a.keyId)).size===actors.length&&new Set(actors.map(a=>sha(a.publicKey))).size===actors.length&&actors.filter(a=>a.role==='owner').length===1,'duplicate_or_missing_owner');
 return {workroomId:c.workroomId,ownerActor:c.ownerActor,actors};
}
function headerFor(c){const policyDigest=digest(c);return {schema:1,workroomId:c.workroomId,policyDigest,genesisDigest:digest({domain:'roomline-workroom-genesis/1',workroomId:c.workroomId,policyDigest})};}
function bytes(domain,keyId,payload){const raw=Buffer.from(canonical({domain,keyId,payload}));ensure(raw.length<=MAX_RECORD-2048,'event_size');return raw;}
function sign(domain,payload,keyId,privateKey){ensure(tok(keyId),'key_id');return {schema:1,keyId,payload:clone(payload),signature:crypto.sign(null,bytes(domain,keyId,payload),privateKey).toString('base64url')};}
const signEvent=(p,k,key)=>sign('roomline-workroom-event/1',p,k,key), signRead=(p,k,key)=>sign('roomline-workroom-read/1',p,k,key);
function verifiedEnvelope(e,domain,actors){
 ensure(exact(e,['schema','keyId','payload','signature'])&&e.schema===1&&tok(e.keyId)&&typeof e.signature==='string'&&/^[-_A-Za-z0-9]{86}$/.test(e.signature)&&e.payload&&tok(e.payload.actorId),'malformed_envelope');
 const a=actors.get(e.payload.actorId);ensure(a&&a.keyId===e.keyId,'unknown_actor_key');let okay=false;try{okay=crypto.verify(null,bytes(domain,e.keyId,e.payload),a.publicKey,Buffer.from(e.signature,'base64url'));}catch{}ensure(okay,'invalid_signature');return a;
}
function filePath(root,name){return path.join(root,name);}
function regFile(p,max=MAX_RECORD){let a,fd;try{a=fs.lstatSync(p);ensure(a.isFile()&&!a.isSymbolicLink()&&a.size<=max,'unsafe_file');fd=fs.openSync(p,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));const b=fs.fstatSync(fd);ensure(b.isFile()&&b.size<=max&&a.ino===b.ino&&a.dev===b.dev,'file_changed');const data=fs.readFileSync(fd);ensure(data.length<=max,'file_size');return data;}finally{if(fd!==undefined)fs.closeSync(fd);}}
function readCanonical(p,max=MAX_RECORD){let raw;try{raw=regFile(p,max);}catch(e){if(e instanceof LedgerError)throw e;fail('missing_or_unreadable');}let o;try{o=JSON.parse(raw.toString('utf8'));ensure(Buffer.from(canonical(o)+'\n').equals(raw),'noncanonical_record');}catch(e){if(e instanceof LedgerError)throw e;fail('malformed_record');}return o;}
function fsyncDir(dir){let fd;try{fd=fs.openSync(dir,'r');fs.fsyncSync(fd);return true;}catch{return false;}finally{if(fd!==undefined)fs.closeSync(fd);}}
function writeTemp(dir,prefix,value){const p=path.join(dir,`${prefix}-${crypto.randomBytes(12).toString('hex')}.tmp`),raw=Buffer.from(canonical(value)+'\n');ensure(raw.length<=MAX_RECORD,'record_size');let fd;try{fd=fs.openSync(p,'wx',0o600);fs.writeFileSync(fd,raw);fs.fsyncSync(fd);}finally{if(fd!==undefined)fs.closeSync(fd);}return p;}
function createRecord(dir,name,value,prefix){const tmp=writeTemp(dir,prefix,value),target=path.join(dir,name);try{fs.linkSync(tmp,target);fs.unlinkSync(tmp);fsyncDir(dir);}catch(e){try{fs.unlinkSync(tmp);}catch{}throw e;}}
function replaceHead(root,head,prior){const tmp=writeTemp(root,'.head',head);try{replaceFileBounded(tmp,filePath(root,'HEAD.json'),Buffer.from(canonical(prior)+'\n'));fsyncDir(root);}catch(e){try{fs.unlinkSync(tmp);}catch{}throw e;}}
function dirSafe(p){const s=fs.lstatSync(p);ensure(s.isDirectory()&&!s.isSymbolicLink(),'unsafe_directory');}
function ensureRoot(root){ensure(typeof root==='string'&&path.isAbsolute(root),'absolute_root_required');dirSafe(root);dirSafe(filePath(root,'events'));}
function checkpoint(h,head){return {workroomId:h.workroomId,policyDigest:h.policyDigest,seq:head.seq,digest:head.digest};}
function initialState(c,h){return {actors:new Map(c.actors.map(a=>[a.actorId,{...clone(a),revoked:false}])),events:new Map(),ids:new Set(),superseded:new Map(),handoffAccepted:new Set(),head:{schema:1,seq:0,digest:h.genesisDigest},lastCommit:0};}
function refOK(ref,state,p,allowed=null,active=true){
 ensure(exact(ref,['seq','digest'])&&Number.isSafeInteger(ref.seq)&&ref.seq>0&&hex(ref.digest),'invalid_reference');const rec=state.events.get(ref.seq);ensure(rec&&rec.digest===ref.digest,'reference_mismatch');const q=rec.envelope.payload;ensure(q.scope===p.scope&&q.data.workId===p.data.workId&&WK.includes(q.kind),'cross_scope_or_work_reference');if(allowed)ensure(allowed.includes(q.kind),'reference_kind');if(active)ensure(!state.superseded.has(ref.seq),'superseded_reference');return rec;
}
function evidenceRefs(xs,state,p){ensure(Array.isArray(xs)&&xs.length<=8&&new Set(xs.map(x=>x?.seq)).size===xs.length,'evidence_refs');for(const x of xs)refOK(x,state,p,null,true);}
function controlData(p,state,a,c){ensure(a.role==='owner'&&a.actorId===c.ownerActor&&p.scope==='private-owner','owner_only_control');const d=p.data;ensure(tok(d?.targetActor)&&d.targetActor!==c.ownerActor,'invalid_control_target');const target=state.actors.get(d.targetActor);ensure(target&&!target.revoked,'unknown_or_revoked_target');if(p.kind==='revoke_actor'){ensure(exact(d,['targetActor','reasonCode'])&&['withdrawn','scope-ended','security'].includes(d.reasonCode),'revoke_schema');target.revoked=true;}else{ensure(exact(d,['targetActor','writeKinds','writeScopes','readScopes'])&&unique(d.writeKinds,target.writeKinds)&&unique(d.writeScopes,target.writeScopes)&&unique(d.readScopes,target.readScopes),'narrow_only');target.writeKinds=[...d.writeKinds];target.writeScopes=[...d.writeScopes];target.readScopes=[...d.readScopes];}}
function workData(p,state,a){const d=p.data;ensure(tok(d?.workId),'work_id');
 // Write-only actors may deposit standalone metadata, but cannot probe existing references.
 if(!['proposal','artifact_ref'].includes(p.kind)||(p.kind==='proposal'&&Array.isArray(d.evidenceRefs)&&d.evidenceRefs.length))ensure(a.readScopes.includes(p.scope),'reference_read_scope_denied');
 if(p.kind==='proposal'){ensure(exact(d,['workId','objectiveCode','evidenceRefs'])&&['research','review','build','coordination'].includes(d.objectiveCode),'proposal_schema');evidenceRefs(d.evidenceRefs,state,p);}
 else if(p.kind==='artifact_ref'){ensure(exact(d,['workId','artifactDigest','artifactKind','evidenceStatus'])&&hex(d.artifactDigest)&&['document','code','test','media','other'].includes(d.artifactKind)&&['observed','reported','unknown'].includes(d.evidenceStatus),'artifact_schema');}
 else if(p.kind==='result'){ensure(exact(d,['workId','proposalRef','outcomeCode','evidenceRefs'])&&['completed','blocked','partial'].includes(d.outcomeCode),'result_schema');refOK(d.proposalRef,state,p,['proposal']);evidenceRefs(d.evidenceRefs,state,p);}
 else if(p.kind==='handoff'){ensure(exact(d,['workId','targetActor','taskRef','artifactRef','purposeCode'])&&tok(d.targetActor)&&d.targetActor!==p.actorId&&['review','continue','coordination'].includes(d.purposeCode),'handoff_schema');const target=state.actors.get(d.targetActor);ensure(target&&!target.revoked&&target.readScopes.includes(p.scope),'handoff_target_scope');refOK(d.taskRef,state,p,['proposal','result','decision']);refOK(d.artifactRef,state,p,['artifact_ref']);}
 else if(p.kind==='handoff_accept'){ensure(exact(d,['workId','handoffRef','acceptanceCode'])&&['accept','decline'].includes(d.acceptanceCode),'handoff_accept_schema');const h=refOK(d.handoffRef,state,p,['handoff']);ensure(h.envelope.payload.data.targetActor===p.actorId&&!state.handoffAccepted.has(h.seq),'handoff_accept_authority');state.handoffAccepted.add(h.seq);}
 else if(p.kind==='decision'){ensure(a.role==='owner'&&exact(d,['workId','resultRef','decisionCode','evidenceRefs'])&&['accept','reject','revise'].includes(d.decisionCode),'decision_schema');refOK(d.resultRef,state,p,['result']);evidenceRefs(d.evidenceRefs,state,p);}
 else {const code=p.kind==='correction'?'correctionCode':'reasonCode';const codes=p.kind==='correction'?['scope','fact','status','attribution']:['new-evidence','revision','withdrawal'];ensure(exact(d,['workId','targetRef','replacementRef',code,'evidenceRefs'])&&codes.includes(d[code]),'revision_schema');const target=refOK(d.targetRef,state,p,['proposal','artifact_ref','result','decision']);const replacement=refOK(d.replacementRef,state,p,[target.envelope.payload.kind]);ensure(replacement.seq>target.seq&&(target.envelope.payload.kind==='decision'?a.role==='owner':(a.role==='owner'||a.role==='reviewer'||a.actorId===target.envelope.payload.actorId)),'revision_authority');evidenceRefs(d.evidenceRefs,state,p);state.superseded.set(target.seq,replacement.seq);}
}
function admit(e,state,c,committedAt,now,history=false){const a=verifiedEnvelope(e,'roomline-workroom-event/1',state.actors),p=e.payload;
 ensure(exact(p,['eventId','workroomId','actorId','issuedAt','expiresAt','expectedSeq','expectedPrev','scope','kind','data'])&&tok(p.eventId)&&p.workroomId===c.workroomId&&tm(p.issuedAt)&&tm(p.expiresAt)&&p.expiresAt>p.issuedAt&&p.expiresAt-p.issuedAt<=FRESH&&tm(committedAt)&&committedAt>=p.issuedAt&&committedAt<=p.expiresAt&&committedAt>=state.lastCommit&&committedAt<=now,'event_time_or_scope');
 ensure(Number.isSafeInteger(p.expectedSeq)&&p.expectedSeq===state.head.seq+1&&p.expectedPrev===state.head.digest,'stale_head');ensure(!state.ids.has(p.eventId),'event_replay');ensure(!a.revoked&&a.writeKinds.includes(p.kind)&&a.writeScopes.includes(p.scope),'actor_scope_denied');
 if(!history)ensure(committedAt===now&&now<=p.expiresAt,'current_admission_expired');
 if(CK.includes(p.kind))controlData(p,state,a,c);else workData(p,state,a);
 state.ids.add(p.eventId);state.lastCommit=committedAt;
}
function recordFor(e,state,committedAt){const base={schema:1,seq:state.head.seq+1,prevDigest:state.head.digest,committedAt,envelope:clone(e)};return {...base,digest:digest(base)};}
function replayRecord(rec,state,c,now){ensure(exact(rec,['schema','seq','prevDigest','committedAt','envelope','digest'])&&rec.schema===1&&rec.seq===state.head.seq+1&&rec.prevDigest===state.head.digest&&hex(rec.digest),'chain_sequence');const {digest:recordDigest,...base}=rec;ensure(digest(base)===recordDigest,'digest_mismatch');admit(rec.envelope,state,c,rec.committedAt,now,true);state.events.set(rec.seq,rec);state.head={schema:1,seq:rec.seq,digest:rec.digest};}
function eventName(seq){return String(seq).padStart(12,'0')+'.json';}
function inspectInternal(root,config,now,expectedCheckpoint){
 ensure(tm(now),'clock');ensureRoot(root);const c=normalizeConfig(config),h=readCanonical(filePath(root,'workroom.json'),MAX_CONFIG);ensure(canonical(h)===canonical(headerFor(c)),'policy_mismatch');const head=readCanonical(filePath(root,'HEAD.json'));ensure(exact(head,['schema','seq','digest'])&&head.schema===1&&Number.isSafeInteger(head.seq)&&head.seq>=0&&head.seq<=MAX_EVENTS&&hex(head.digest),'head_schema');
 const names=fs.readdirSync(filePath(root,'events'));ensure(names.length<=MAX_EVENTS+MAX_PENDING,'journal_bound');const eventNames=names.filter(x=>/^\d{12}\.json$/.test(x)).sort();const temps=names.filter(x=>/^\.event-[a-f0-9]{24}\.tmp$/.test(x));ensure(eventNames.length+temps.length===names.length&&temps.length<=MAX_PENDING,'unexpected_journal_entry');ensure(eventNames.length>=head.seq&&eventNames.length<=head.seq+1,'truncated_or_multiple_orphans');
 const state=initialState(c,h);for(let i=1;i<=head.seq;i++){ensure(eventNames[i-1]===eventName(i),'journal_gap');replayRecord(readCanonical(path.join(root,'events',eventNames[i-1])),state,c,now);}
 ensure(state.head.digest===head.digest,'head_digest_mismatch');
 if(expectedCheckpoint!==undefined&&expectedCheckpoint!==null){const x=expectedCheckpoint;ensure(exact(x,['workroomId','policyDigest','seq','digest'])&&x.workroomId===h.workroomId&&x.policyDigest===h.policyDigest&&Number.isSafeInteger(x.seq)&&x.seq>=0&&x.seq<=head.seq&&hex(x.digest),'checkpoint_mismatch');ensure((x.seq===0?h.genesisDigest:state.events.get(x.seq)?.digest)===x.digest,'checkpoint_mismatch');}
 let pending=null;if(eventNames.length===head.seq+1){const n=head.seq+1;ensure(eventNames[head.seq]===eventName(n),'orphan_gap');pending=readCanonical(path.join(root,'events',eventName(n))); // verify against separately reconstructed state, not committed view
 const check=initialState(c,h);for(const rec of state.events.values())replayRecord(rec,check,c,now);replayRecord(pending,check,c,now);}
 return {c,h,state,pending,directorySync:'best-effort; power-loss guarantee depends on filesystem'};
}
function project(state,scope){
 const stripRefs=x=>Array.isArray(x)?x.map(stripRefs):x&&typeof x==='object'?Object.fromEntries(Object.entries(x).filter(([k])=>k!=='seq').map(([k,v])=>[k,stripRefs(v)])):x;
 return [...state.events.values()].filter(rec=>rec.envelope.payload.scope===scope&&WK.includes(rec.envelope.payload.kind)).map(rec=>{const p=rec.envelope.payload;const actor=state.actors.get(p.actorId);const data=stripRefs(p.data);if(scope==='public'&&p.kind==='handoff'){delete data.targetActor;const target=state.actors.get(p.data.targetActor);data.targetActorRef=sha(target.publicKey);}return {recordDigest:rec.digest,actorRole:actor?.role||'unknown',actorRef:actor?sha(actor.publicKey):null,kind:p.kind,scope:p.scope,issuedAt:p.issuedAt,data,superseded:state.superseded.has(rec.seq)};});
}
function summarize(x){return {status:x.pending?'recovery-required':'verified',checkpoint:checkpoint(x.h,x.state.head),publicView:project(x.state,'public'),pendingRecovery:!!x.pending,claimCeiling:'verified local signed metadata chain and external checkpoint if supplied; no underlying artifact/content verification or fresh authority',directorySync:x.directorySync};}
function verifyWorkroom(root,config,{expectedCheckpoint,now=Date.now()}={}){return summarize(inspectInternal(root,config,now,expectedCheckpoint));} // no writes, no locks
function initializeWorkroom(root,config){ensure(typeof root==='string'&&path.isAbsolute(root),'absolute_root_required');const c=normalizeConfig(config),h=headerFor(c);if(!fs.existsSync(root))fs.mkdirSync(root,{mode:0o700});dirSafe(root);ensure(fs.readdirSync(root).length===0,'nonempty_root');fs.mkdirSync(filePath(root,'events'),{mode:0o700});createRecord(root,'workroom.json',h,'.header');createRecord(root,'HEAD.json',{schema:1,seq:0,digest:h.genesisDigest},'.headinit');return checkpoint(h,{seq:0,digest:h.genesisDigest});}
function lockInfo(root){try{const raw=regFile(filePath(root,'writer.lock'),4096);return {state:'present',digest:sha(raw)};}catch(e){if(e.code==='ENOENT')return {state:'absent'};return {state:'unreadable'};}}
function acquire(root,name,clock){const p=filePath(root,name);let fd;try{fd=fs.openSync(p,'wx',0o600);}catch{fail(name==='writer.lock'?'writer_busy':'recovery_busy');}const value={schema:1,nonce:crypto.randomBytes(20).toString('hex'),pid:process.pid,createdAt:clock()};const raw=Buffer.from(canonical(value)+'\n');try{fs.writeFileSync(fd,raw);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}return {p,digest:sha(raw)};}
function release(lock){try{if(sha(regFile(lock.p,4096))===lock.digest)fs.unlinkSync(lock.p);}catch{};}
class WorkroomLedger{
 constructor(root,config,{clock=Date.now,expectedCheckpoint,faultInjector=null}={}){this.root=root;this.config=normalizeConfig(config);this.clock=clock;this.expectedCheckpoint=expectedCheckpoint;this.faultInjector=faultInjector;this.readSeen=new Set();}
 initialize(){return initializeWorkroom(this.root,this.config);}
 inspect(){return verifyWorkroom(this.root,this.config,{expectedCheckpoint:this.expectedCheckpoint,now:this.clock()});}
 lockInfo(){return lockInfo(this.root);}
 append(envelope){ensureRoot(this.root);if(fs.existsSync(filePath(this.root,'recovery.lock')))fail('recovery_busy');const lock=acquire(this.root,'writer.lock',this.clock);try{
  if(fs.existsSync(filePath(this.root,'recovery.lock')))fail('recovery_busy');const now=this.clock(),x=inspectInternal(this.root,this.config,now,this.expectedCheckpoint);ensure(!x.pending,'recovery_required');ensure(x.state.head.seq<MAX_EVENTS,'journal_full');
  // Verify semantic admission against current state before publishing any file.
  admit(envelope,x.state,x.c,now,now,false);const rec=recordFor(envelope,x.state,now);createRecord(filePath(this.root,'events'),eventName(rec.seq),rec,'.event');
  if(this.faultInjector)this.faultInjector('after-event-publish');replaceHead(this.root,{schema:1,seq:rec.seq,digest:rec.digest},x.state.head);const cp=checkpoint(x.h,{seq:rec.seq,digest:rec.digest});this.expectedCheckpoint=cp;return {seq:rec.seq,digest:rec.digest,checkpoint:cp,status:'committed_metadata'};
 }finally{release(lock);}}
 recover({expectedLockDigest=null,writerStoppedConfirmed=false}={}){
  ensureRoot(this.root);const lock=acquire(this.root,'recovery.lock',this.clock);try{
   const w=lockInfo(this.root);if(w.state==='present')ensure(writerStoppedConfirmed===true&&hex(expectedLockDigest)&&expectedLockDigest===w.digest,'stale_lock_not_authorized');else ensure(w.state==='absent','unreadable_lock');
   const x=inspectInternal(this.root,this.config,this.clock(),this.expectedCheckpoint);let head=x.state.head;
   if(x.pending){head={schema:1,seq:x.pending.seq,digest:x.pending.digest};replaceHead(this.root,head,x.state.head);}
   if(w.state==='present'){ensure(lockInfo(this.root).digest===expectedLockDigest,'lock_changed');fs.unlinkSync(filePath(this.root,'writer.lock'));}
   const cp=checkpoint(x.h,head);this.expectedCheckpoint=cp;return {status:x.pending?'recovered_verified_orphan':'verified_no_orphan',checkpoint:cp};
  }finally{release(lock);}}
 readView(envelope){const now=this.clock(),x=inspectInternal(this.root,this.config,now,this.expectedCheckpoint),a=verifiedEnvelope(envelope,'roomline-workroom-read/1',x.state.actors),p=envelope.payload;ensure(exact(p,['requestId','workroomId','actorId','scope','issuedAt','expiresAt'])&&tok(p.requestId)&&p.workroomId===x.c.workroomId&&tm(p.issuedAt)&&tm(p.expiresAt)&&p.issuedAt<=now&&now<=p.expiresAt&&p.expiresAt-p.issuedAt<=FRESH&&!a.revoked&&a.readScopes.includes(p.scope),'read_scope_or_expiry');ensure(!this.readSeen.has(p.requestId)&&this.readSeen.size<MAX_EVENTS,'read_replay');this.readSeen.add(p.requestId);return {status:'metadata_view',scope:p.scope,records:project(x.state,p.scope),claimCeiling:'metadata and digests only; no underlying artifact or fresh authority'};}
}
module.exports={WorkroomLedger,initializeWorkroom,verifyWorkroom,signEvent,signRead,LedgerError};
