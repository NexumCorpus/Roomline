"""Roomline portable MCP v2: read-only supplied-state planning and advisory evidence.
No Discord/network calls, capture, model, credential access or arm creation. All live claims are bounded.
"""
from __future__ import annotations
import argparse,json,math,re,sys,time,hashlib,subprocess,shutil
from pathlib import Path
import base_control as b
import workroom_query as wq
import owner_continuity_query as oq
import roaming_query as rq
BASE=Path(__file__).resolve().parent
MODES=b.MODES
MODE_SPEC={
 'private-owner-v1':{'guests':0,'audience':'private','owner':['hear-dot','send-mic'],'guest':[],'max_seconds':115,'evidence':'packaged_source_offline_tested','files':['build.ps1','setup.ps1','revoke.ps1','launch.ps1','new-arm.cjs','doctor.cjs','preflight.cjs','transport.cjs','verification_budget.cjs','gate.cjs','policy.cjs','package.json','package-lock.json','adapter/EndpointPolicy.cs','adapter/Program.cs','adapter/Roomline.Pcm.csproj','adapter/packages.lock.json']},
 'private-listener-v1':{'guests':1,'audience':'private','owner':['hear-dot','send-mic'],'guest':['hear-dot'],'max_seconds':120,'evidence':'reported_bounded_transport','files':[]},
 'group-duplex-v1':{'guests':1,'audience':'private','owner':['hear-dot','send-mic'],'guest':['hear-dot','send-mic'],'max_seconds':120,'evidence':'reported_bounded_transport','files':[]},
 'public-general-duplex-v1':{'guests':2,'audience':'public','owner':['hear-dot','send-mic'],'guest':['hear-dot','send-mic'],'max_seconds':120,'evidence':'reported_public_demo','files':[]},
 'silent-owner-v1':{'guests':0,'audience':'private','owner':['send-mic'],'guest':[],'max_seconds':300,'evidence':'reported_bounded_transport','files':[]},
 'public-general-silent-owner-v1':{'guests':2,'audience':'public','owner':['send-mic'],'guest':[],'max_seconds':120,'evidence':'reported_public_silent','files':[]},
 'public-general-lease-v1':{'guests':2,'audience':'public','owner':['hear-dot','send-mic'],'guest':['hear-dot','send-mic'],'max_seconds':900,'evidence':'staged_lease_not_live_qualified_here','files':[]},
}
CAPS={
 'voice-transport':{'status':'packaged_source_offline_tested','scope':'Optional private owner-only transport source; separate historical lab owner/group trials.','evidence':'Exact candidate built and tested offline; independent live qualification absent','ceiling':'Not an official native connector, live deployment proof or shipped group/public transport.'},
 'consent-gate':{'status':'staged_offline','scope':'One-shot exact consent receipt, monotonic revocation and direction gate.','evidence':'offline consent-contract fixtures passed in council review','ceiling':'Not a live event-delivery proof or automatic authority.'},
 'interaction-lease':{'status':'staged_offline','scope':'Bounded soft renewal from verified addressed-turn witness within immutable hard consent expiry.','evidence':'offline lease fixtures passed; separate staged public lease source','ceiling':'No hidden native transcript API; current idle deadline is not observable from an arm file.'},
 'public-silent':{'status':'reported_demonstrated','scope':'Owner speech routed into native call; replies stay private, no public voice egress.','evidence':'prior public silent mode observed by controller','ceiling':'Does not establish current transport or consent validity.'},
 'stream-inspection':{'status':'proposed','scope':'Owner+streamer authorize visible-window visual-only inspection, on demand.','evidence':'official Discord Watch Stream/Pop Out UI and Dot screen-permission guidance','ceiling':'No screen capture, audio, continuous viewing, or stream API available here.'},
 'room-sense':{'status':'staged_offline','scope':'Advisory social floor, recipient and audience judgment on structured supplied facts.','evidence':'23 fictional Node policy fixtures reported passed; fixed local adapter integration','ceiling':'No facts authenticated by tool, no speech or delivery authority.'},
 'collaboration-policy':{'status':'packaged_offline_policy','scope':'Independent signed adapter-attested invitations, grants, membership, scoped floor advice and metadata-only handoff','evidence':'separate adversarial fixture tests and portable source','ceiling':'No live event mapper, native identity proof, consent proof, persistence or automatic delivery.'},
 'room-roaming-policy':{'status':'packaged_offline_policy','scope':'Disclosed standing reaction/explicit consent, independent revocation, session/epoch-bound metadata-only room transition plan','evidence':'signed adapter-attestation synthetic policy and independent fixtures','ceiling':'No actual account/native identity, consent truth, live state, joining, media or automatic execution verified.'},
 'owner-continuity':{'status':'packaged_offline_policy','scope':'Explicit host-pinned scoped owner direction continuity and metadata-only resume status','evidence':'local unkeyed hash-chain, independent head anchor, actual offline interruption/partial correction fixtures','ceiling':'Owner attribution and progress are supplied assertions; no native memory, identity, completion, action or disclosure authority.'},
 'durable-workroom':{'status':'packaged_offline_policy','scope':'Optional explicit metadata-only workroom verification and queries','evidence':'offline durable-workroom fixtures and fixed verifier','ceiling':'No native identity, consent, external effects, auto-delivery or verified truth of actor assertions.'},
 'local-mcp-v2':{'status':'implemented_fixture_testable','scope':'Local stdio tools for planning, evidence/metadata, no mutation.','evidence':'package tests and local manifest','ceiling':'Not registered in native assistant, no external access.'},
}
FILE_NAMES=('server.py','base_control.py','test_server.py','README.md','codex-readonly.example.toml','room_sense.cjs','room_sense_adapter.cjs','room_sense.test.cjs','test_stdio.py','workroom_query.py','test_workroom_stdio.py','owner_continuity_query.py','test_owner_continuity_stdio.py','roaming_query.py','test_roaming_stdio.py')
FIXTURES={'last_session_receipt':'sanitized-last-session.json','route_diagnostics':'sanitized-route-observation.json','general_coordination_receipt':'sanitized-general-coordination.json'}
SCOPE='operator-supplied sanitized aggregate, not independently verified by MCP'
class Denied(b.Denied):pass

def require(condition,message):
    if not condition:raise Denied(message)
def exact(a,keys):require(isinstance(a,dict) and set(a)==set(keys),'Invalid fields; exact schema required')
def count(x,maximum):return type(x) is int and 0<=x<=maximum
def valid_id(x):return isinstance(x,str) and re.fullmatch(r'\d{17,20}',x) is not None
def mode_spec(mode):require(isinstance(mode,str) and mode in MODE_SPEC,'Unknown mode');return MODE_SPEC[mode]
def ceiling(data,text):return {**data,'claim_ceiling':text}
def digest(obj):return hashlib.sha256(json.dumps(obj,sort_keys=True,separators=(',',':')).encode()).hexdigest()

def plan_session(a):
    exact(a,['mode','room_id','owner_id','guest_ids','requested_ttl_seconds'])
    spec=mode_spec(a['mode']);guests=a['guest_ids'];ttl=a['requested_ttl_seconds']
    require(valid_id(a['room_id']) and valid_id(a['owner_id']),'Exact snowflake room and owner IDs required')
    require(isinstance(guests,list) and len(guests)==spec['guests'] and all(valid_id(x) for x in guests) and len(set(guests))==len(guests) and a['owner_id'] not in guests,'Mode requires exact distinct guest count')
    require(a['room_id'] not in [a['owner_id'],*guests],'Room and participant IDs must be distinct roles')
    require(type(ttl) is int and 1<=ttl<=spec['max_seconds'],'Requested TTL exceeds mode bound')
    roles=[{'role':'owner','required_scopes':spec['owner'],'consent':'explicit owner mic/listener scope, same native call and routing'}]+[{'role':f'guest-{i+1}','required_scopes':spec['guest'],'consent':'independent exact direction-specific receipt' if spec['guest'] else 'no mic or public audio egress; exact roster and awareness of silent owner-only route'} for i in range(len(guests))]
    steps=['verify current native call and dedicated audio endpoint binding','verify exact room identity, mode, roster and channel permissions','issue a fresh session-specific one-shot consent challenge outside this planning tool','verify each required receipt before admission','invalidate prior session and flush queues before audience change','stop on consent revoke, roster change, loss of route or native call end']
    if spec['audience']=='public':steps.insert(1,'owner explicitly accepts public audience/join risk and sharing scope; no private-to-public carryover')
    if a['mode']=='public-general-lease-v1':steps.append('soft idle lease renewal must use verified addressed interaction only and never extend 900-second hard consent expiry')
    return ceiling({'status':'plan_only','mode':a['mode'],'participant_count':len(guests)+1,'audience':spec['audience'],'requested_ttl_seconds':ttl,'max_planned_mode_ttl_seconds':spec['max_seconds'],'max_qualified_mode_ttl_seconds':spec['max_seconds'],'ttl_field_note':'Legacy field describes policy planning bound, not live qualification','transport_packaged':bool(spec['files']),'live_ready':False,'binding_digest':digest(a),'role_requirements':roles,'preconditions':steps,'arm_created':False},'Plan binds supplied IDs by digest; it does not verify identities, collect consent, authorize, join, arm, or change an existing call.')

def coarse_receipt(name,obj):
    # Date precision supplied by controller; no invented clock time or age.
    common={'schema_version','source','observed_date_local','timezone','time_precision','mode'}
    require(type(obj.get('schema_version')) is int and obj['schema_version']==2 and obj.get('source')=='operator-supplied-sanitized','Unapproved coarse receipt source')
    tz=obj.get('timezone');precision=obj.get('time_precision')
    require(isinstance(obj.get('observed_date_local'),str) and re.fullmatch(r'\d{4}-\d{2}-\d{2}',obj['observed_date_local']) is not None and isinstance(tz,str) and len(tz)<=96 and (tz=='UTC' or re.fullmatch(r'[A-Za-z_]+(?:/[A-Za-z0-9_+.-]+){1,3}',tz) is not None) and precision in ('date-only','morning','afternoon','evening','night'),'Coarse observation date, supplied timezone label and precision required')
    import datetime
    datetime.date.fromisoformat(obj['observed_date_local'])
    if name=='last_session_receipt':
        exact(obj,common|{'owner_frames','guest_subscriptions','outbound_audio','input_drops','input_stale'})
        require(obj['mode']=='public-general-silent-owner-v1','Coarse session is silent-owner mode only')
        require(all(count(obj[k],10_000_000) for k in ('owner_frames','guest_subscriptions','input_drops','input_stale')) and type(obj['outbound_audio']) is bool,'Invalid coarse session counters')
    elif name=='route_diagnostics':
        exact(obj,common|{'first_run','second_run'})
        require(obj['mode']=='public-general-duplex-v1','Coarse route receipt is General duplex only')
        first=obj['first_run'];second=obj['second_run'];exact(first,['source_frames_delivered','reported_drops','reported_stale']);exact(second,['outgoing_drops'])
        require(isinstance(first['source_frames_delivered'],list) and len(first['source_frames_delivered'])==3 and all(count(x,10_000_000) for x in first['source_frames_delivered']) and all(count(first[k],10_000_000) for k in ('reported_drops','reported_stale')) and count(second['outgoing_drops'],10_000_000),'Invalid bounded historical counters')
    else:raise Denied('Coarse schema not approved for this receipt')
    contradictory=name=='last_session_receipt' and (obj['outbound_audio'] or obj['guest_subscriptions']!=0)
    out={'status':'scope_violation' if contradictory else 'supplied_historical_transport_observation','source':SCOPE,'age_seconds':None,'time_precision':precision+', exact clock time not supplied','timezone_verified':False,'receipt':{k:v for k,v in obj.items() if k not in ('source','schema_version')}}
    if contradictory:out['integrity_warning']='Supplied silent-owner receipt reports outbound audio or guest subscriptions; preserve as unresolved scope contradiction, not a successful run.'
    return ceiling(out,'Controller-supplied historical transport counts with coarse date only. Not current connectivity, native human speaker attribution, audio content, or independently reverified here.')

def read_receipt(package,name,now):
    path=package/FIXTURES[name]
    try:obj=b.parse_obj(b.regular_read(path,8192))
    except FileNotFoundError:return ceiling({'status':'unavailable','source':SCOPE},'No operator-supplied sanitized receipt exists; no state inferred.')
    except (ValueError,OSError,TypeError):return ceiling({'status':'invalid','source':SCOPE},'Receipt unreadable or invalid; no state inferred.')
    try:
        if obj.get('schema_version')==2:return coarse_receipt(name,obj)
        if name=='last_session_receipt':
            exact(obj,['schema_version','source','observed_at_unix','mode','duration_seconds','inbound_frames','outbound_frames','dropped_frames','suppressed_frames','timer_misses','stop_reason','native_reply_observed'])
            mode_spec(obj['mode']);require(count(obj['duration_seconds'],900),'Invalid duration');require(all(count(obj[k],10_000_000) for k in ('inbound_frames','outbound_frames','dropped_frames','suppressed_frames','timer_misses')),'Invalid counters');require(obj['stop_reason'] in ('owner_stop','expiry','roster_change','route_change','native_call_end','transport_error','unknown'),'Invalid stop reason');require(type(obj['native_reply_observed']) is bool,'Expected boolean')
        elif name=='route_diagnostics':
            exact(obj,['schema_version','source','observed_at_unix','mode','dedicated_endpoints','route_exclusive_reported','device_binding_match_reported','timer_misses','outbound_stale_frames','inbound_dropped_frames','queue_high_water_frames'])
            mode_spec(obj['mode']);require(count(obj['dedicated_endpoints'],4),'Invalid endpoint count');require(type(obj['route_exclusive_reported']) is bool and type(obj['device_binding_match_reported']) is bool,'Expected boolean flags');require(all(count(obj[k],10_000_000) for k in ('timer_misses','outbound_stale_frames','inbound_dropped_frames','queue_high_water_frames')),'Invalid route counters')
        else:
            exact(obj,['schema_version','source','observed_at_unix','scope','exact_channel_verified_by_supplier','participant_count','bot_count','opted_listener_count','opted_mic_count','messages_considered'])
            require(obj['scope']=='exact General fixture' and obj['exact_channel_verified_by_supplier'] is True,'Exact reported General scope required');require(all(count(obj[k],1000) for k in ('participant_count','bot_count','opted_listener_count','opted_mic_count','messages_considered')),'Invalid bounded counts');require(obj['bot_count']<=obj['participant_count'] and obj['opted_listener_count']<=obj['participant_count'] and obj['opted_mic_count']<=obj['participant_count'],'Inconsistent counts')
        require(obj['schema_version']==1 and type(obj['schema_version']) is int and obj['source']=='operator-supplied-sanitized','Unapproved receipt origin')
        at=obj['observed_at_unix'];require(type(at) in (int,float) and math.isfinite(at) and 0<at<=now,'Invalid observation time')
        age=round(now-at,2)
        out={'status':'supplied_not_independently_verified','source':SCOPE,'age_seconds':age,'receipt':{k:v for k,v in obj.items() if k not in ('source','schema_version')}}
        silent='mode' in obj and 'hear-dot' not in mode_spec(obj['mode'])['owner']
        if silent and ((name=='last_session_receipt' and obj['outbound_frames']!=0) or (name=='route_diagnostics' and obj['outbound_stale_frames']!=0)):
            out.update(status='scope_violation',integrity_warning='Supplied silent-mode receipt reports outbound activity; preserve the count as an unresolved scope contradiction, not a successful run.')
        return ceiling(out,'Historical supplied aggregate only; no transcript/audio, raw account roster, live connection or independent verification.')
    except (Denied,TypeError,KeyError,ValueError):return ceiling({'status':'invalid','source':SCOPE},'Receipt failed exact schema, bounds or provenance check; nothing returned.')

def redacted_status(store,allow_stop):
    status=store.status()
    if not allow_stop:status['voice_permit'].pop('stop_ticket',None)
    return status

def mode_readiness(mode,store,package):
    spec=mode_spec(mode);src=Path(package).parent/'transport-windows'
    def present(relative):
        try:
            path=src/relative
            parts=[src,*(src.joinpath(*Path(relative).parts[:i]) for i in range(1,len(Path(relative).parts)+1))]
            return not any(x.is_symlink() or getattr(x.lstat(),'st_file_attributes',0)&0x400 for x in parts) and path.is_file()
        except OSError:return False
    presence={n:present(n) for n in spec['files']};packaged=bool(presence) and all(presence.values());status=redacted_status(store,False)
    return ceiling({'mode':mode,'evidence_status':spec['evidence'],'required_file_presence':presence,'packaged_source_present':packaged,'artifact_presence_ready':False,'live_ready':False,'current_local_metadata':status,'max_ttl_seconds':spec['max_seconds'],'admission':'not checked; requires new/current consent, route and native call qualification'},'Packaged source-file presence and redacted metadata only; artifact_presence_ready and live_ready remain false. Does not establish binary build, effective room permission, device exclusivity, live Discord, current consent, or a working call.')

def route_diagnostics(mode,store,package,now):
    spec=mode_spec(mode);oneway='hear-dot' not in spec['owner'];expected={'dot_in':'operator-selected dedicated assistant microphone capture endpoint','bot_out':'operator-selected paired bridge render endpoint','dot_out':'not used' if oneway else 'operator-selected dedicated assistant speaker render endpoint','bot_in':'not used' if oneway else 'operator-selected paired bridge capture endpoint'}
    raw=read_receipt(package,'route_diagnostics',now)
    if raw.get('receipt',{}).get('mode')!=mode and raw.get('status') in ('supplied_not_independently_verified','supplied_historical_transport_observation','scope_violation'):raw=ceiling({'status':'different_mode','source':SCOPE},'Stored observation does not apply to requested mode.')
    return ceiling({'mode':mode,'expected_route':expected,'observed_metadata':raw,'latency_diagnosis':['separate native model response time from PCM queue age','measure timestamped ingress/dequeue and timer misses','fail closed on stale or changed route; never lower consent checks to save latency']},'Expected route labels and supplied aggregate only; does not enumerate, open, or inspect actual audio devices or capture sound.')

def plan_stream(a):
    exact(a,['room_id','streamer_id','owner_confirmed','streamer_confirmed','requested_seconds'])
    require(valid_id(a['room_id']) and valid_id(a['streamer_id']) and a['room_id']!=a['streamer_id'],'Distinct exact room and streamer IDs required');require(type(a['owner_confirmed']) is bool and type(a['streamer_confirmed']) is bool,'Consent flags must be booleans');require(type(a['requested_seconds']) is int and 1<=a['requested_seconds']<=30,'Visual request must be 1–30 seconds')
    return ceiling({'status':'plan_only' if a['owner_confirmed'] and a['streamer_confirmed'] else 'blocked_pending_explicit_consent','binding_digest':digest(a),'max_request_seconds':a['requested_seconds'],'steps':['owner and exact streamer grant visual-only scope for this request','owner manually opens exact authorized Discord Watch Stream and Pop Out/focus window','mute stream audio; select only the visible authorized window with Dot screen permission','inspect on-demand visual sample only via approved UI, no recording or local saved frames','stop on window or streamer/room change, revocation, or expiry'],'capture_performed':False},'Plans a permitted visual inspection only. Confirmation flags are supplied, not verified consent. No screen capture, stream access, audio, or continuous video observation.')

def release_health(store,package,allow_stop):
    try:
        d=b.parse_obj(b.regular_read(package/'release-manifest.json',8192));files=d.get('sha256',{});require(isinstance(files,dict) and set(files)==set(FILE_NAMES),'Manifest mismatch');checks={f:b.sha(b.regular_read(package/f,256*1024))==files[f] for f in FILE_NAMES}
    except (Denied,OSError,ValueError,TypeError):checks={f:False for f in FILE_NAMES}
    return ceiling({'package_hashes_match':all(checks.values()),'package_files':checks,'local_metadata':redacted_status(store,allow_stop)},'Local manifest integrity and metadata only, not cryptographic publisher authenticity or live operational proof.')

def is_enum(x,items):return isinstance(x,str) and x in items
def room_sense(a):
    exact(a,['snapshot','proposal']);x=a['snapshot'];y=a['proposal']
    exact(x,['mode','roomVerified','rosterFresh','consentCurrent','observationAgeMs','superseded','roomAudience','permissions','speaker','addressee','floor','preferences']);exact(y,['act','fit','contentAudience'])
    require(is_enum(x['mode'],('presence-only','read','speak')) and is_enum(x['roomAudience'],('shared','private-owner','unknown')),'Invalid mode or room audience')
    require(all(type(x[k]) is bool for k in ('roomVerified','rosterFresh','consentCurrent','superseded')) and count(x['observationAgeMs'],600000),'Invalid boolean/freshness fields')
    exact(x['permissions'],['read','roomSpeak','privateOwnerReply']);require(all(type(v) is bool for v in x['permissions'].values()),'Invalid permission fields')
    q=x['speaker'];exact(q,['accountVerified','ref','isVerifiedOwner']);require(type(q['accountVerified']) is bool and type(q['isVerifiedOwner']) is bool and isinstance(q['ref'],str) and re.fullmatch(r'[A-Za-z][A-Za-z0-9_-]{0,47}',q['ref']) is not None,'Speaker ref must be a bounded opaque alias, not raw account ID')
    q=x['addressee'];exact(q,['observed','transportConfirmed','inference']);require(is_enum(q['observed'],('direct-self','other-directed','open-room','mention-as-topic','unknown')) and type(q['transportConfirmed']) is bool and is_enum(q['inference'],('none','possibly-self','likely-self')),'Invalid addressee fields')
    q=x['floor'];exact(q,['state','recipientAnswerObserved']);require(is_enum(q['state'],('open','other-pending','other-active','overlap','uncertain')) and type(q['recipientAnswerObserved']) is bool,'Invalid floor fields')
    exact(x['preferences'],['expressive']);require(type(x['preferences']['expressive']) is bool,'Invalid preference')
    require(is_enum(y['act'],('answer','contribution','reaction','clarify','none')) and is_enum(y['fit'],('strong','light','none','uncertain')) and is_enum(y['contentAudience'],('public-approved','private-only','unknown')),'Invalid proposal')
    payload=json.dumps(a,ensure_ascii=True).encode();require(len(payload)<=8192,'Input exceeds adapter budget')
    # Exact, host-selected runtime & fixed adapter. No shell, no dynamically supplied command or path.
    node=shutil.which('node')
    require(node is not None and Path(node).is_file(),'Host Node runtime unavailable')
    try:
        done=subprocess.run([str(node),str(BASE/'room_sense_adapter.cjs')],input=payload,capture_output=True,timeout=3,check=True,cwd=BASE,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        require(len(done.stdout)<=4096,'Adapter output exceeds limit');out=json.loads(done.stdout)
        require(isinstance(out,dict) and out.get('autoTransmit') is False and out.get('deliveryRequiresFreshAuthorization') is True,'Unsafe room-sense result')
    except (OSError,subprocess.SubprocessError,ValueError,TypeError):raise Denied('Room-sense adapter unavailable or invalid')
    return ceiling({'status':'advisory_on_supplied_facts','observation_provenance':'caller-supplied or hypothetical, not independently verified','permission_verified':False,'connection_verified':False,'can_transmit':False,'requires_fresh_live_gate':True,'recommendation':out},'All snapshot facts are caller-supplied and not authenticated by MCP. Pure advisory only; no raw Discord reading, speech, or delivery authority.')

def schema(props):return {'type':'object','properties':props,'required':list(props),'additionalProperties':False}
def tool(name,desc,props):return {'name':name,'description':desc,'inputSchema':schema(props),'annotations':{'readOnlyHint':True,'openWorldHint':False}}
def enum(*items):return {'type':'string','enum':list(items)}
RBOOL={'type':'boolean'}
ROOM_SNAPSHOT=schema({'mode':enum('presence-only','read','speak'),'roomVerified':RBOOL,'rosterFresh':RBOOL,'consentCurrent':RBOOL,'observationAgeMs':{'type':'integer','minimum':0,'maximum':600000},'superseded':RBOOL,'roomAudience':enum('shared','private-owner','unknown'),'permissions':schema({'read':RBOOL,'roomSpeak':RBOOL,'privateOwnerReply':RBOOL}),'speaker':schema({'accountVerified':RBOOL,'ref':{'type':'string','pattern':'^[A-Za-z][A-Za-z0-9_-]{0,47}$'},'isVerifiedOwner':RBOOL}),'addressee':schema({'observed':enum('direct-self','other-directed','open-room','mention-as-topic','unknown'),'transportConfirmed':RBOOL,'inference':enum('none','possibly-self','likely-self')}),'floor':schema({'state':enum('open','other-pending','other-active','overlap','uncertain'),'recipientAnswerObserved':RBOOL}),'preferences':schema({'expressive':RBOOL})})
ROOM_PROPOSAL=schema({'act':enum('answer','contribution','reaction','clarify','none'),'fit':enum('strong','light','none','uncertain'),'contentAudience':enum('public-approved','private-only','unknown')})
MODE={'type':'string','enum':sorted(MODE_SPEC)};ID={'type':'string','pattern':'^\\d{17,20}$'};BOOL={'type':'boolean'}
EXTRA=[tool('plan_session_change','Build exact bounded consent and audience transition plan; no arm or external action.',{'mode':MODE,'room_id':ID,'owner_id':ID,'guest_ids':{'type':'array','items':ID,'maxItems':2},'requested_ttl_seconds':{'type':'integer','minimum':1,'maximum':900}}),tool('mode_readiness','Inspect required file presence, known evidence and local metadata for exact mode.',{'mode':MODE}),tool('inspect_capability','Read one verified/staged/proposed capability and its evidence ceiling.',{'capability_id':{'type':'string','enum':sorted(CAPS)}}),tool('last_session_receipt','Read only fixed operator-supplied sanitized last-session aggregate; absence is unknown.',{}),tool('route_diagnostics','Compare expected route and bounded supplied metadata; no device or audio capture.',{'mode':MODE}),tool('plan_stream_inspection','Plan on-demand visible authorized visual-only stream inspection; no actual screenshot.',{'room_id':ID,'streamer_id':ID,'owner_confirmed':BOOL,'streamer_confirmed':BOOL,'requested_seconds':{'type':'integer','minimum':1,'maximum':30}})]
EXTRA.append(tool('room_sense','Pure advisory floor/recipient/audience recommendation on supplied structured facts; no auto-transmit.',{'snapshot':ROOM_SNAPSHOT,'proposal':ROOM_PROPOSAL}))
WORKROOM_TOOLS=[tool('workroom_summary','Read public shared workroom projection after verification against a separately supplied checkpoint; no private global chain detail.',{}),tool('workroom_decisions','Read bounded unresolved decision metadata and provenance; no decision authority.',{}),tool('workroom_artifacts','Read bounded shared artifact digest records and evidence classification; no content.',{}),tool('workroom_handoffs','Read bounded workroom handoff metadata across epochs; no automatic delivery.',{}),tool('workroom_provenance','Resolve one exact public signed record digest and its metadata references; no private records.',{'record_digest':{'type':'string','pattern':'^[a-f0-9]{64}$'}})]
OWNER_CONTINUITY_TOOLS=[tool('owner_continuity_scope_status','Return counts only for the exact host-selected owner task scope and independently retained head; no private content.',{}),tool('owner_continuity_resume_status','Compare the exact preapproved host-pinned private handoff against current scoped directions; status/counts only, no action authority.',{})]
ROAMING_TOOL=tool('room_transition_plan','Verify current signed host-supplied standing-consent, retired source epoch and prepared target session metadata; plan only, no native identity, joining or audio.',{})
GENERAL=tool('general_coordination_receipt','Optional read of fixed operator-supplied sanitized General aggregate, no raw messages, identifiers or network.',{})
BASE_TOOLS=[t for t in b.TOOLS if t['name'] in ('bridge_status','capability_catalog','release_health')]
class Server(b.Server):
    def __init__(self,store=None,allow_stop=False,allow_general=False,package=BASE,workroom_dir=None,workroom_trust=None,owner_continuity_dir=None,owner_continuity_trust=None,roaming_dir=None,roaming_trust=None):
        super().__init__(store,allow_stop);self.allow_general=allow_general;self.package=Path(package);self.workroom_dir=wq.workroom_root(workroom_dir) if workroom_dir is not None else None;self.workroom_trust=wq.workroom_root(workroom_trust) if workroom_trust is not None else None
        require((self.workroom_dir is None)==(self.workroom_trust is None),'Workroom and independent trust directories must both be explicitly provided')
        if self.workroom_dir is not None:
            require(self.workroom_dir!=self.workroom_trust and self.workroom_dir not in self.workroom_trust.parents and self.workroom_trust not in self.workroom_dir.parents,'Workroom and trust directories must be distinct and non-nested')
            for directory in (self.workroom_dir,self.workroom_trust):require(directory!=self.store.root and directory not in self.store.root.parents and self.store.root not in directory.parents,'Workroom, trust and bridge fixture directories must be distinct and non-nested')
        self.owner_continuity_dir=oq.owner_root(owner_continuity_dir) if owner_continuity_dir is not None else None
        self.owner_continuity_trust=oq.owner_root(owner_continuity_trust) if owner_continuity_trust is not None else None
        require((self.owner_continuity_dir is None)==(self.owner_continuity_trust is None),'Owner continuity store and independent trust directories must both be explicitly provided')
        if self.owner_continuity_dir is not None:
            roots=[self.store.root,self.owner_continuity_dir,self.owner_continuity_trust,*([self.workroom_dir,self.workroom_trust] if self.workroom_dir is not None else [])]
            require(all(a!=b and a not in b.parents and b not in a.parents for i,a in enumerate(roots) for b in roots[i+1:]),'Owner continuity, workroom, trust and bridge directories must be distinct and non-nested')
        self.roaming_dir=rq.roaming_root(roaming_dir) if roaming_dir is not None else None
        self.roaming_trust=rq.roaming_root(roaming_trust) if roaming_trust is not None else None
        require((self.roaming_dir is None)==(self.roaming_trust is None),'Roaming bundle and separate trust directories must both be explicitly provided')
        if self.roaming_dir is not None:
            roots=[self.store.root,self.roaming_dir,self.roaming_trust,*([self.workroom_dir,self.workroom_trust] if self.workroom_dir is not None else []),*([self.owner_continuity_dir,self.owner_continuity_trust] if self.owner_continuity_dir is not None else [])]
            require(all(a!=b and a not in b.parents and b not in a.parents for i,a in enumerate(roots) for b in roots[i+1:]),'Roaming, workroom, owner continuity, trust and bridge directories must be distinct and non-nested')
    def tools(self):return [t for t in BASE_TOOLS if self.allow_stop or t['name']!='stop_bridge']+EXTRA+([GENERAL] if self.allow_general else [])+(WORKROOM_TOOLS if self.workroom_dir is not None else [])+(OWNER_CONTINUITY_TOOLS if self.owner_continuity_dir is not None else [])+([ROAMING_TOOL] if self.roaming_dir is not None else [])
    def dispatch(self,m):
        if not isinstance(m,dict) or m.get('jsonrpc')!='2.0' or m.get('method') not in ('tools/list','tools/call'):
            out=super().dispatch(m)
            if isinstance(out,dict) and isinstance(m,dict) and m.get('method')=='initialize' and 'result' in out:out['result']['serverInfo']={'name':'Roomline-readonly-v5','version':'5.0.0'}
            return out
        if 'id' not in m:return None
        i=m['id'];method=m['method'];p=m.get('params',{})
        if not isinstance(i,(str,int)) or isinstance(i,bool):return b.failure(None,-32600,'Invalid ID')
        if not self.initialized:return b.failure(i,-32002,'Initialize first')
        if not isinstance(p,dict):return b.failure(i,-32602,'Invalid params')
        if method=='tools/list':return b.response(i,{'tools':self.tools()})
        name=p.get('name');a=p.get('arguments',{})
        if not isinstance(name,str) or name not in {t['name'] for t in self.tools()}:return b.failure(i,-32602,'Unknown or disabled tool')
        
        try:
            require(isinstance(a,dict),'Invalid arguments')
            if name=='plan_session_change':value=plan_session(a)
            elif name=='mode_readiness':exact(a,['mode']);value=mode_readiness(a['mode'],self.store,self.package)
            elif name=='inspect_capability':
                exact(a,['capability_id']);require(isinstance(a['capability_id'],str) and a['capability_id'] in CAPS,'Unknown capability');value={'capability_id':a['capability_id'],**CAPS[a['capability_id']],'claim_ceiling':CAPS[a['capability_id']]['ceiling']}
                if a['capability_id']=='voice-transport':value['historical_transport_receipt']=read_receipt(self.store.root,'route_diagnostics',self.store.clock())
                if a['capability_id']=='public-silent':value['historical_transport_receipt']=read_receipt(self.store.root,'last_session_receipt',self.store.clock())
            elif name=='last_session_receipt':exact(a,[]);value=read_receipt(self.store.root,name,self.store.clock())
            elif name=='route_diagnostics':exact(a,['mode']);value=route_diagnostics(a['mode'],self.store,self.store.root,self.store.clock())
            elif name=='plan_stream_inspection':value=plan_stream(a)
            elif name=='room_sense':value=room_sense(a)
            elif name=='general_coordination_receipt':exact(a,[]);value=read_receipt(self.store.root,name,self.store.clock())
            elif name=='bridge_status':exact(a,[]);value=ceiling(redacted_status(self.store,self.allow_stop),'Local metadata only; no live call verified.')
            elif name=='capability_catalog':exact(a,[]);value=ceiling({'capabilities':CAPS,'modes':{k:{'evidence_status':v['evidence'],'max_ttl_seconds':v['max_seconds'],'audience':v['audience'],'transport_packaged':bool(v['files']),'live_ready':False} for k,v in MODE_SPEC.items()}},'Reported and staged status distinguished; no current live verification.')
            elif name=='release_health':exact(a,[]);value=release_health(self.store,self.package,self.allow_stop)
            elif name in wq.QUERIES:
                exact(a,['record_digest'] if name=='workroom_provenance' else []);value=wq.query_workroom(self.workroom_dir,self.workroom_trust,name,a.get('record_digest'))
            elif name in oq.QUERIES:exact(a,[]);value=oq.query_owner_continuity(self.owner_continuity_dir,self.owner_continuity_trust,name)
            elif name==rq.TOOL:exact(a,[]);value=rq.query_transition(self.roaming_dir,self.roaming_trust)
            return b.response(i,b.result(value,error=bool((name in wq.QUERIES or name in oq.QUERIES or name==rq.TOOL) and value.get('ok') is not True)))
        except (Denied,b.Denied,wq.WorkroomDenied,oq.ContinuityDenied,rq.RoamingDenied) as e:return b.response(i,b.result({'error':str(e)},True))
        except Exception:return b.response(i,b.result({'error':'Local operation failed safely'},True))
if __name__=='__main__':
    cli=argparse.ArgumentParser(description='Roomline read-only supplied-state stdio MCP')
    cli.add_argument('--state-dir',required=True,help='Explicit sanitized metadata/fixture directory')
    cli.add_argument('--allow-general-receipt',action='store_true',help='Read optional sanitized General aggregate')
    cli.add_argument('--workroom-dir',help='Explicit authorized metadata-only workroom directory; enables five read-only workroom queries')
    cli.add_argument('--workroom-trust',help='Separately retained public-key policy and checkpoint directory; required with --workroom-dir')
    cli.add_argument('--owner-continuity-dir',help='Explicit host-approved owner continuity journal; read-only metadata queries only')
    cli.add_argument('--owner-continuity-trust',help='Separately retained exact scope, expected head and optional approved handoff hash')
    cli.add_argument('--roaming-dir',help='Explicit fresh signed roaming metadata bundle directory')
    cli.add_argument('--roaming-trust',help='Separately retained roaming public-key policy and checkpoint; both directories required')
    args=cli.parse_args()
    b.serve(Server(b.BridgeStore(args.state_dir),allow_general=args.allow_general_receipt,workroom_dir=args.workroom_dir,workroom_trust=args.workroom_trust,owner_continuity_dir=args.owner_continuity_dir,owner_continuity_trust=args.owner_continuity_trust,roaming_dir=args.roaming_dir,roaming_trust=args.roaming_trust))

