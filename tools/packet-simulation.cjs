'use strict';
// Deterministic, abstract label simulation. Never records, encodes, opens or transmits media.
class PacketSession {
 constructor({clock,owner='fixture-owner',bot='fixture-bot',room='fixture-private-room',ttlMs=115000,queueLimit=8,maxAgeMs=160}={}){
  if(typeof clock!=='function'||owner===bot||!Number.isFinite(ttlMs)||ttlMs<=0||ttlMs>115000||!Number.isInteger(queueLimit)||queueLimit<1||queueLimit>8||!Number.isFinite(maxAgeMs)||maxAgeMs<=0||maxAgeMs>160)throw Error('fixture configuration');
  Object.assign(this,{clock,owner,bot,room,ttlMs,queueLimit,maxAgeMs,state:'idle',epoch:0,deadline:0,queue:[],drops:0,stale:0,reason:null,last:clock()});
 }
 exact(roster,joined){const expected=joined?[this.owner,this.bot]:[this.owner];return Array.isArray(roster)&&roster.length===expected.length&&new Set(roster).size===expected.length&&expected.every(x=>roster.includes(x));}
 time(){const t=this.clock();if(!Number.isFinite(t)||t<this.last){this.close('clock-invalid');return null;}this.last=t;return t;}
 valid(){const now=this.time();if(now===null||!['armed','live'].includes(this.state))return false;if(now>=this.deadline){this.close('expiry');return false;}return true;}
 arm({room,roster,operatorAttestsNativeCall,operatorAttestsDedicatedRoutes,consent}={}){
  const now=this.time();if(this.state!=='idle'||now===null)return false;
  if(room!==this.room||!this.exact(roster,false)||operatorAttestsNativeCall!==true||operatorAttestsDedicatedRoutes!==true||consent!==true){this.close('arm-denied');return false;}
  this.deadline=now+this.ttlMs;this.epoch++;this.state='armed';return true;
 }
 join({room,roster}={}){if(!this.valid()||this.state!=='armed')return false;if(room!==this.room||!this.exact(roster,true)){this.close('roster-denied');return false;}this.state='live';return true;}
 observe({room,roster,operatorAttestationStillValid,consent,transportReady}={}){
  if(!this.valid()||this.state!=='live')return false;
  if(room!==this.room||!this.exact(roster,true)||operatorAttestationStillValid!==true||consent!==true||transportReady!==true){this.close('withdrawn');return false;}return true;
 }
 enqueue({epoch,direction,source,route,label}={}){
  if(!this.valid()||this.state!=='live'||epoch!==this.epoch||typeof label!=='string'||label.length>32)return false;
  const allowed=direction==='in'&&source===this.owner&&route==='bridge-render'||direction==='out'&&source==='attested-native-output'&&route==='bridge-capture';if(!allowed)return false;
  if(this.queue.length>=this.queueLimit){this.queue.shift();this.drops++;}
  this.queue.push({epoch,direction,label,at:this.last});return true;
 }
 take(direction){if(!this.valid()||this.state!=='live')return null;
  while(true){const i=this.queue.findIndex(p=>p.direction===direction);if(i<0)break;const [p]=this.queue.splice(i,1);if(this.last-p.at>this.maxAgeMs){this.stale++;continue;}if(p.epoch!==this.epoch)continue;return p.label;}
  return null;
 }
 close(reason='revoke'){if(this.state==='closed')return;this.state='closed';this.reason=reason;this.queue=[];this.epoch++;}
 snapshot(){return {state:this.state,epoch:this.epoch,drops:this.drops,stale:this.stale,queued:this.queue.length,reason:this.reason,nativeCallVerified:false,routesVerified:false,mediaTransmitted:false,simulationOnly:true};}
}
module.exports={PacketSession};
