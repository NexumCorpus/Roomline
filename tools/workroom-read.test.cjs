'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {createDemoFixture,runDemo}=require('./workroom-demo.cjs');
const {queryWorkroom}=require('./workroom-read.cjs');
test('disposable two-writer fictional demo preserves authority and unresolved work',()=>{
 const report=runDemo();assert(report.ok);assert.equal(report.total,14);assert(report.checks.every(c=>c.pass));assert.equal(report.processesReopened,2);
});
test('workroom reader refuses wrong/private digest, duplicate-key pin, and mixed trust directory',()=>{
 const parent=fs.mkdtempSync(path.join(os.tmpdir(),'roomline-reader-test-')),root=path.join(parent,'fixture');
 try{
  const demo=createDemoFixture(root);assert(demo.ok);
  const j=path.join(root,'journal'),t=path.join(root,'trust');
  const artifact=queryWorkroom(j,t,'artifacts').records[0];assert(artifact);
  const p=queryWorkroom(j,t,'provenance',artifact.recordDigest);assert(p.ok);assert.equal(p.record.recordDigest,artifact.recordDigest);
  assert(!queryWorkroom(j,t,'provenance','0'.repeat(64)).ok);assert(!queryWorkroom(j,j,'summary').ok);
  const pin=path.join(t,'checkpoint.json'),original=fs.readFileSync(pin,'utf8');
  fs.writeFileSync(pin,original.trim().slice(0,-1)+',"digest":"'+('0'.repeat(64))+'"}');
  const blocked=queryWorkroom(j,t,'summary');assert.equal(blocked.ok,false);assert.equal(blocked.publicRecordCount,undefined);
 }finally{fs.rmSync(parent,{recursive:true,force:true});}
});
test('tampered journal fails without returning shared metadata',()=>{
 const parent=fs.mkdtempSync(path.join(os.tmpdir(),'roomline-reader-test-')),root=path.join(parent,'fixture');
 try{
  assert(createDemoFixture(root).ok);const j=path.join(root,'journal'),t=path.join(root,'trust');
  const f=path.join(j,'events',fs.readdirSync(path.join(j,'events'))[0]);fs.appendFileSync(f,' ');
  const q=queryWorkroom(j,t,'summary');assert.equal(q.ok,false);assert.equal(q.records,undefined);
 }finally{fs.rmSync(parent,{recursive:true,force:true});}
});
