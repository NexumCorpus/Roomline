'use strict';
// Offline proof gate, not a live integration or speech recognizer.
// This only evaluates separately supplied role/turn metadata and native observations.
// No PCM, account IDs, transcript export, network or generated speech.
const ROLES=['owner','guest'];
function qualifyTurnWitness({plan,transport,native,origin='synthetic'}={}){
  const failed=[];
  const result=()=>({verdict:failed.length?'not-qualified':origin==='synthetic'?'synthetic-match':'reported-match',failed,
    scope:'One ordered, declared-alias exchange; does not authenticate a human voice or prove general speaker recognition, native transcript accuracy, or conversational quality.'});
  if(!['synthetic','observed-local'].includes(origin)){failed.push('invalid-origin');return result();}
  if(!Array.isArray(plan)||plan.length!==2||new Set(plan.map(x=>x?.role)).size!==2||!plan.every(x=>ROLES.includes(x?.role)&&typeof x?.phrase==='string'&&x.phrase.trim()&&typeof x?.spokenLabel==='string'&&x.spokenLabel.trim())||new Set(plan.map(x=>x.phrase.trim().toLowerCase())).size!==2||new Set(plan.map(x=>x.spokenLabel.trim().toLowerCase())).size!==2){failed.push('plan-missing-distinct-labels-and-challenges');return result();}
  // Aggregate totals cannot substitute for ordered, role-bound actual turns.
  if(!transport||!Array.isArray(transport.turns)||transport.turns.length!==2||!Number.isSafeInteger(transport.epoch)||transport.epoch<1){failed.push('ordered-transport-turns-missing');return result();}
  if(!native||!Array.isArray(native.reports)||native.reports.length!==2||native.channel!=='actual-native-call'||native.sameCall!==true){failed.push('native-report-missing');return result();}
  if(origin==='observed-local'&&(transport.status!=='observed' || native.status!=='observed' || native.ownerAudiblyConfirmed!==true)){failed.push('independent-live-witness-missing');}
  if(transport.consentValidThroughout!==true||transport.membershipStable!==true||transport.overlapObserved!==false||transport.uncertaintyObserved!==false)failed.push('uncertain-transport');
  let prior=-Infinity,lastTurn=0;
  for(let i=0;i<2;i++){
    const p=plan[i],t=transport.turns[i],n=native.reports[i];
    if(!t||t.role!==p.role||t.epoch!==transport.epoch||!Number.isSafeInteger(t.turn)||t.turn<=lastTurn||!Number.isFinite(t.startMs)||!Number.isFinite(t.endMs)||t.startMs<prior||t.endMs<=t.startMs||!Number.isSafeInteger(t.framesDelivered)||t.framesDelivered<1||t.framesDropped!==0||t.framesSuppressed!==0){failed.push('ordered-turn-'+(i+1));}
    prior=t?.endMs??Infinity;lastTurn=t?.turn??Infinity;
    if(!n||n.role!==p.role||n.spokenLabel!==p.spokenLabel||n.phrase!==p.phrase||n.labelExplicitlyHeard!==true||n.uncertain!==false)failed.push('native-label-or-challenge-'+(i+1));
  }
  return result();
}
module.exports={qualifyTurnWitness};
