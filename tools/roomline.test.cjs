'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),cp=require('node:child_process');
const {validate,validateProduct,product,simulate}=require('./roomline.cjs');
const ROOT=path.resolve(__dirname,'..');
function copyFixture(){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'roomline-source-test-'));
 const files=fs.readFileSync(path.join(ROOT,'SHA256SUMS'),'utf8').trimEnd().split(/\r?\n/).map(l=>l.slice(66));
 for(const f of [...files,'SHA256SUMS']){
  assert(/^[A-Za-z0-9._/-]+$/.test(f)&&!f.split('/').includes('..'));
  const dest=path.join(tmp,f);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(path.join(ROOT,f),dest);
 }
 return tmp;
}
test('synthetic quickstart has explicit bounded admission/revocation and scope checks',()=>{
 const out=simulate();assert(out.ok&&out.fixtureOnly);assert.equal(out.total,9);assert(out.checks.every(x=>x.pass));
});
test('clean distribution, corruption and unmanifested file fail closed',()=>{
 const dir=copyFixture();
 try{
  assert(validate(dir,{strict:true}).ok);
  fs.appendFileSync(path.join(dir,'README.md'),'fixture tamper');
  assert.equal(validate(dir).code,'source-modified');
  fs.copyFileSync(path.join(ROOT,'README.md'),path.join(dir,'README.md'));
  fs.writeFileSync(path.join(dir,'local-unmanifested.txt'),'not read');
  assert.equal(validate(dir).code,'unexpected-files');
  fs.unlinkSync(path.join(dir,'local-unmanifested.txt'));
  fs.unlinkSync(path.join(dir,'README.md'));
  assert.equal(validate(dir).code,'source-missing');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('module schema rejects cycles, duplicate IDs, path escapes, and arbitrary verification commands',()=>{
 const m=product(ROOT);
 assert(validateProduct(m,ROOT).ok);
 const clone=()=>JSON.parse(JSON.stringify(m));
 let v=clone();v.modules[0].dependencies=['developer-workflow'];assert.equal(validateProduct(v,ROOT).code,'module-cycle');
 v=clone();v.modules.push(v.modules[0]);assert.equal(validateProduct(v,ROOT).code,'module-schema');
 v=clone();v.modules[0].entry='../escape';assert.equal(validateProduct(v,ROOT).code,'module-schema');
 v=clone();v.modules[0].verify='arbitrary-command';assert.equal(validateProduct(v,ROOT).code,'module-schema');
 v=clone();v.modules[0].dependencies=['missing-module'];assert.equal(validateProduct(v,ROOT).code,'module-dependency');
});
test('CLI returns single machine-readable JSON and rejects unsupported options',()=>{
 const run=args=>cp.spawnSync(process.execPath,[path.join(ROOT,'tools','roomline.cjs'),...args],{cwd:ROOT,encoding:'utf8',timeout:30000});
 const success=run(['quickstart','--json']);assert.equal(success.status,0);assert(JSON.parse(success.stdout).fixtureOnly);
 const invalid=run(['validate','--launch']);assert.equal(invalid.status,2);assert.equal(invalid.stdout,'');
 const caps=run(['capabilities','--json']);assert.equal(caps.status,0);assert.equal(JSON.parse(caps.stdout).affiliation,'independent');
});
test('strict package validation distinguishes dev build directories',()=>{
 const dir=copyFixture();
 try{
  const nm=path.join(dir,'node_modules');fs.mkdirSync(nm);fs.writeFileSync(path.join(nm,'fixture.txt'),'not read');
  assert(validate(dir).ok);assert.equal(validate(dir,{strict:true}).code,'unexpected-files');
  fs.writeFileSync(path.join(dir,'onboarding-receipt.json'),'local receipt is ignored, never trusted');
  assert(validate(dir).ok);assert.equal(validate(dir,{strict:true}).code,'unexpected-files');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('unified workroom-demo command verifies source then runs separate fictional writers',()=>{
 const p=cp.spawnSync(process.execPath,[path.join(ROOT,'tools','roomline.cjs'),'workroom-demo','--json'],{cwd:ROOT,encoding:'utf8',timeout:30000});
 assert.equal(p.status,0);const out=JSON.parse(p.stdout);assert(out.ok&&out.fixtureOnly);assert.equal(out.total,14);assert.equal(out.processesReopened,2);
});

test('unified continuity-demo command verifies source then resumes a fictional scoped owner checkpoint without authority',()=>{
 const p=cp.spawnSync(process.execPath,[path.join(ROOT,'tools','roomline.cjs'),'continuity-demo','--json'],{cwd:ROOT,encoding:'utf8',timeout:30000});
 assert.equal(p.status,0);const out=JSON.parse(p.stdout);assert(out.ok&&out.fixtureOnly);assert.equal(out.total,12);assert.equal(out.resumeAfterCorrection.result.changedCount,1);assert.equal(out.resumeAfterCorrection.result.retainedCount,1);assert.equal(out.resumeAfterCorrection.canExecute,false);
});

test('unified roaming-demo uses unchanged informed standing consent and leaves live admission false',()=>{
 const p=cp.spawnSync(process.execPath,[path.join(ROOT,'tools','roomline.cjs'),'roaming-demo','--json'],{cwd:ROOT,encoding:'utf8',timeout:30000});assert.equal(p.status,0);const x=JSON.parse(p.stdout);assert(x.ok&&x.fixtureOnly);assert.equal(x.total,10);assert.equal(x.before.standingConsentReClickRequired,false);assert.equal(x.before.autoJoin,false);assert.equal(x.afterWithdrawal.ok,false);
});
