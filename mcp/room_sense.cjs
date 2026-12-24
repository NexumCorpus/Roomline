'use strict';

/*
 * Room Sense: an advisory decision surface, not a voice/chat transport.
 * Boundaries use verified transport facts; conversational fit is model judgment,
 * never an authority source. No API, audio capture, text storage or auto-delivery.
 */
const audiences=new Set(['shared','private-owner','unknown']);
const modes=new Set(['presence-only','read','speak']);
const relationships=new Set(['direct-self','other-directed','open-room','mention-as-topic','unknown']);
const floorStates=new Set(['open','other-pending','other-active','overlap','uncertain']);
const acts=new Set(['answer','contribution','reaction','clarify','none']);
const fits=new Set(['strong','light','none','uncertain']);
const classifications=new Set(['public-approved','private-only','unknown']);
function out(disposition,audience,act,reason,extra={}){
  return {disposition,audience,speechAct:act,reason,...extra,
    autoTransmit:false,deliveryRequiresFreshAuthorization:true};
}
const hold=(why)=>out('silent','none','hold',why);
function adviseRoom(snapshot,proposal){
  if(!snapshot||!proposal||!audiences.has(snapshot.roomAudience)||!modes.has(snapshot.mode)||!relationships.has(snapshot.addressee?.observed)||
      !floorStates.has(snapshot.floor?.state)||!acts.has(proposal.act)||!fits.has(proposal.fit)||
      !classifications.has(proposal.contentAudience))return hold('invalid-or-incomplete-input');
  const p=snapshot.permissions||{},speaker=snapshot.speaker||{},floor=snapshot.floor,
    relation=snapshot.addressee.observed;
  // These facts must come from the trusted caller's transport/grant record, not from
  // a pasted message, semantic model output, or this policy's own recommendation.
  if(snapshot.mode==='presence-only')return hold('presence-is-not-reading-or-speaking');
  if(p.read!==true||snapshot.roomVerified!==true||snapshot.rosterFresh!==true||snapshot.consentCurrent!==true)
    return hold('room-or-reading-authority-not-current');
  if(!Number.isFinite(snapshot.observationAgeMs)||snapshot.observationAgeMs<0||snapshot.observationAgeMs>1500||snapshot.superseded===true)
    return hold('stale-or-superseded-turn');
  // No addressee decision based on a guessed display name or quoted first person text.
  const exactSpeaker=speaker.accountVerified===true&&typeof speaker.ref==='string'&&speaker.ref.length>0;
  const exactOwner=exactSpeaker&&speaker.isVerifiedOwner===true;
  const canPrivate=p.privateOwnerReply===true&&exactOwner;
  if(snapshot.roomAudience==='private-owner'&&!exactOwner)return hold('private-owner-scope-identity-not-established');
  const exactDirect=relation==='direct-self'&&snapshot.addressee.transportConfirmed===true&&exactSpeaker;
  const inferredDirect=snapshot.addressee.inference==='possibly-self'||snapshot.addressee.inference==='likely-self';
  // Stale/ambiguous floor can still be interesting; defer until it settles instead
  // of inventing a target or stealing somebody's turn.
  if(floor.state==='overlap'||floor.state==='uncertain')return hold('overlap-or-floor-uncertain');
  if(proposal.act==='none'||proposal.fit==='none')return hold('nothing-worth-adding');
  // Audience constraints before taste. Private material stays private; unknown
  // classification is not permission. Do not paraphrase protected details publicly.
  if(proposal.contentAudience!=='public-approved' && snapshot.roomAudience==='shared'){
    if(exactDirect&&canPrivate)return out('consider','private-owner',proposal.act==='answer'?'answer':'clarification','private-material-never-for-room',
      {guidance:'Use only separately approved private delivery. Do not disclose that private material exists to the room.'});
    return hold('private-or-unclassified-material-in-shared-room');
  }
  const roomCanSpeak=snapshot.mode==='speak'&&p.roomSpeak===true&&
    (snapshot.roomAudience==='shared'||snapshot.roomAudience==='private-owner');
  if(exactDirect){
    if(floor.state==='other-active'||floor.state==='other-pending')
      return out('consider','none','hold','direct-address-but-wait-for-opening',{guidance:'Re-evaluate on the next fresh floor event.'});
    if(!roomCanSpeak){
      return canPrivate?out('consider','private-owner',proposal.act,'read-mode-private-reply-only'):hold('read-does-not-authorize-room-speech');
    }
    if(proposal.fit==='uncertain'||proposal.act==='clarify')return out('ask','room','clarification','direct-but-needs-a-small-clarification');
    return out('speak','room',proposal.act,'verified-direct-invitation',{guidance:'A concise native response may fit; listener can still choose silence.'});
  }
  if(relation==='other-directed'){
    if(floor.state!=='open'||floor.recipientAnswerObserved!==true)return hold('someone-else-has-the-floor');
    if(proposal.act==='answer')return hold('not-the-addressee');
    if(!roomCanSpeak)return hold('read-does-not-authorize-room-speech');
    if(proposal.act==='contribution'||proposal.act==='reaction')
      return out('consider','room',proposal.act,'independent-contribution-after-recipient',{guidance:'Do not answer as the person addressed. Offer your own observation only if it actually fits.'});
    return hold('uninvited-clarification-of-someone-elses-exchange');
  }
  if(floor.state!=='open')return hold('wait-for-opening');
  if(inferredDirect && !exactDirect){
    // A likely spoken name or vague pronoun can invite a question but cannot turn
    // a model guess into exact transport attribution.
    if(roomCanSpeak&&exactSpeaker&&proposal.fit==='strong')
      return out('ask','room','clarification','likely-but-unverified-address',{guidance:'A short “did you mean me?” is enough; do not answer an assumed question.'});
    return hold('recipient-not-established');
  }
  if(!roomCanSpeak)return hold('read-does-not-authorize-room-speech');
  // Openness does not demand a revelation. A wry aside, acknowledgment or thoughtful
  // silence can all be good; taste and context remain for the assistant to judge.
  if(proposal.act==='answer'&&relation!=='open-room')return hold('mention-is-not-an-invitation');
  if(proposal.fit==='strong'||proposal.fit==='light'&&snapshot.preferences?.expressive===true){
    return out('consider','room',proposal.act,'open-floor-candidate',
      {guidance:'Banter or a small observation can fit. Do not force wit, perform interest, interrupt, or attribute quoted speech to the current speaker.',attribution:exactSpeaker?'verified-account':'unverified-speaker'});
  }
  return hold('no-clear-opening-or-fit');
}
module.exports={adviseRoom};

