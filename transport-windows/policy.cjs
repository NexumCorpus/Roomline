'use strict';
const fs=require('node:fs'),crypto=require('node:crypto');
const TTL=115000,MAX_BYTES=8192;
const snow=x=>typeof x==='string'&&/^\d{17,20}$/.test(x);
const own=(o,keys)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const routeKeys=['dotIn','dotOut','botIn','botOut'];
function validRoutes(r){return own(r,routeKeys)&&routeKeys.every(k=>typeof r[k]==='string'&&r[k]===r[k].trim()&&r[k].length>0&&r[k].length<=180&&!/default|desktop|system mixer|loopback|[\x00-\x1f]/i.test(r[k]))&&new Set(routeKeys.map(k=>r[k].toLowerCase())).size===4;}
function validEndpointIds(ids){return own(ids,routeKeys)&&routeKeys.every(k=>typeof ids[k]==='string'&&/^\{0\.0\.[01]\.00000000\}\.\{[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\}$/i.test(ids[k])&&ids[k].startsWith(k.endsWith('In')?'{0.0.1.':'{0.0.0.'))&&new Set(routeKeys.map(k=>ids[k].toLowerCase())).size===4;}
function validConfig(c){return own(c,['schema','guild','room','owner','bot','routes','endpointIds'])&&c.schema==='roomline.private.v2'&&[c.guild,c.room,c.owner,c.bot].every(snow)&&new Set([c.guild,c.room,c.owner,c.bot]).size===4&&validRoutes(c.routes)&&validEndpointIds(c.endpointIds);}
function validArm(a,c,now=Date.now()){
 if(!validConfig(c)||!own(a,['mode','guild','room','owner','bot','nonce','source','consent','callReady','routes','endpointIds','issued_at_unix','expires_at_unix'])||a.mode!=='private-owner-v2'||a.source!=='owner-local-control'||a.consent!==true||a.callReady!==true||!/^[a-zA-Z0-9_-]{32,128}$/.test(a.nonce??'')||!['guild','room','owner','bot'].every(k=>a[k]===c[k]))return false;
 if(!validEndpointIds(a.endpointIds)||!routeKeys.every(k=>a.endpointIds[k]===c.endpointIds[k]))return false;
 if(!own(a.routes,[...routeKeys,'verified'])||a.routes.verified!==true||!routeKeys.every(k=>a.routes[k]===c.routes[k]))return false;
 const i=a.issued_at_unix*1000,e=a.expires_at_unix*1000;
 return typeof a.issued_at_unix==='number'&&typeof a.expires_at_unix==='number'&&Number.isFinite(i)&&Number.isFinite(e)&&i<=now&&e>now&&e-i>0&&e-i<=TTL;
}
function makeArm(c,now=Date.now()){
 if(!validConfig(c))throw Error('invalid config');
 return {mode:'private-owner-v2',guild:c.guild,room:c.room,owner:c.owner,bot:c.bot,nonce:crypto.randomBytes(24).toString('base64url'),source:'owner-local-control',consent:true,callReady:true,routes:{...c.routes,verified:true},endpointIds:{...c.endpointIds},issued_at_unix:Math.floor(now/1000),expires_at_unix:Math.floor(now/1000)+TTL/1000};
}
function boundedRead(p){const st=fs.lstatSync(p);if(!st.isFile()||st.isSymbolicLink()||st.size>MAX_BYTES)throw Error('file refused');const raw=fs.readFileSync(p);if(raw.length>MAX_BYTES)throw Error('file refused');return {raw,value:JSON.parse(raw.toString('utf8'))};}
function cutoff(a,wall=Date.now,mono=()=>performance.now()){
 const deadline=mono()+Math.max(0,a.expires_at_unix*1000-wall());let revoked=false;
 return {deadline,valid(){if(wall()>=a.expires_at_unix*1000||mono()>=deadline)revoked=true;return !revoked;},revoke(){revoked=true;}};
}
module.exports={TTL,MAX_BYTES,validConfig,validArm,makeArm,boundedRead,cutoff};
