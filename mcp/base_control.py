"""Portable Roomline synthetic-state MCP. No network, no live credentials, no model.
Read-only MCP stdio JSON-RPC. Explicit state directory, no mutation.
"""
from __future__ import annotations
import base64,hashlib,json,math,os,re,stat,sys,time
from pathlib import Path
BASE=Path(__file__).resolve().parent
MAX_ARM=4096
MAX_LINE=65536
VERSIONS={'2024-11-05','2025-03-26','2025-06-18','2025-11-25'}
MODE_TTL={'private-owner-v1':115,'private-listener-v1':120,'group-duplex-v1':120,'public-general-duplex-v1':120,'silent-owner-v1':300,'public-general-silent-owner-v1':120,'public-general-lease-v1':900}
MODES=set(MODE_TTL)
SILENT_MODE='public-general-silent-owner-v1'
LEASE_MODE='public-general-lease-v1'
SILENT_ROUTES={'botOut','dotIn'}
FULL_ROUTES={*SILENT_ROUTES,'dotOut','botIn'}
def route_descriptor(routes,keys):
    if not isinstance(routes,dict) or set(routes)!=keys|{'verified'} or routes['verified'] is not True:return False
    labels=[routes[k] for k in keys]
    return all(isinstance(x,str) and 1<=len(x)<=128 and x.strip()==x and not re.search(r'default|global|desktop|system[- ]?mix|loopback',x,re.I) for x in labels) and len(set(x.casefold() for x in labels))==len(labels)
def snow(x):return isinstance(x,str) and bool(re.fullmatch(r'\d{17,20}',x))
def new_public_schema(a,mode,raw):
    if len(raw)>1024 or not all(snow(a.get(k)) for k in ('guild','bot','owner','room')) or len({a[k] for k in ('guild','bot','owner','room')})!=4 or a.get('listener') is not None or a.get('guest') is not None:raise Denied('Malformed public mode identity envelope')
    common={'mode','source','consent','callReady','nonce','expires_at_unix','guild','bot','owner','room','guests','routes','publicRoomConfirmed'}
    expected=common|({'privateRepliesConfirmed','ownerMicConsent'} if mode==SILENT_MODE else {'publicJoinRiskAcknowledged','ownerShareConfirmed','renewal_key_present'})
    if set(a)!=expected:raise Denied('Expected exact sanitized public permit metadata')
    guests=a.get('guests')
    if not isinstance(guests,list) or len(guests)!=2:raise Denied('Malformed public roster envelope')
    if mode==SILENT_MODE:
        if not all(a.get(k) is True for k in ('publicRoomConfirmed','privateRepliesConfirmed','ownerMicConsent')) or not route_descriptor(a.get('routes'),SILENT_ROUTES) or 'renewKey' in a:raise Denied('Malformed silent mode envelope')
        ids=guests
    else:
        if not all(a.get(k) is True for k in ('publicRoomConfirmed','publicJoinRiskAcknowledged','ownerShareConfirmed')) or not route_descriptor(a.get('routes'),FULL_ROUTES):raise Denied('Malformed lease mode envelope')
        if 'renewKey' in a or a.get('renewal_key_present') is not True:raise Denied('Expected sanitized renewal-presence flag, never a renewal key')
        if not all(isinstance(g,dict) and set(g)=={'id','guestListenerConsent','guestMicConsent'} and g.get('guestListenerConsent') is True and g.get('guestMicConsent') is True for g in guests):raise Denied('Malformed guest consent envelope')
        ids=[g.get('id') for g in guests]
    if not all(snow(i) and i not in (a['bot'],a['owner'],a['guild'],a['room']) for i in ids) or len(set(ids))!=2:raise Denied('Malformed public roster envelope')
MAX_PRESENCE_AGE=15
class Denied(ValueError):pass

def sha(raw):return hashlib.sha256(raw).hexdigest()
def parse_obj(raw):
    def object_pairs(pairs):
        d={}
        for k,v in pairs:
            if k in d:raise Denied('Duplicate field')
            d[k]=v
        return d
    x=json.loads(raw.decode('utf-8-sig'),object_pairs_hook=object_pairs,parse_constant=lambda _:(_ for _ in ()).throw(Denied('Nonfinite JSON')))
    if not isinstance(x,dict):raise Denied('Expected object')
    return x

def regular_read(p,maximum):
    st=p.lstat()
    if not stat.S_ISREG(st.st_mode) or getattr(st,'st_file_attributes',0)&0x400 or st.st_size>maximum:raise Denied('Unsafe or oversized local state file')
    with p.open('rb') as f:raw=f.read(maximum+1)
    if len(raw)>maximum:raise Denied('Oversized local state file')
    return raw

def arm_summary(raw,now):
    a=parse_obj(raw)
    if 'renewKey' in a or any(k in a for k in ('token','password','api_key','secret','credential')):raise Denied('Unsanitized permit input')
    mode=a.get('mode')
    if mode not in MODES:raise Denied('Unknown arm mode')
    # The transport remains the authority for actual identity/room/endpoint admission.
    if a.get('source')!='owner-local-control' or a.get('consent') is not True or a.get('callReady') is not True:raise Denied('Arm is not owner-confirmed')
    expires=a.get('expires_at_unix');nonce=a.get('nonce')
    if type(expires) not in (int,float) or not math.isfinite(expires) or not isinstance(nonce,str) or not re.fullmatch(r'[A-Za-z0-9_-]{16,128}',nonce):raise Denied('Malformed arm timing')
    if expires>now+MODE_TTL[mode]:raise Denied('Arm expiry outside qualified launcher envelope')
    if mode in {SILENT_MODE,LEASE_MODE}:new_public_schema(a,mode,raw)
    elif set(a)!={'mode','source','consent','callReady','nonce','expires_at_unix'}:raise Denied('Expected exact sanitized permit metadata')
    active=expires>now
    out={'state':'permit_file_present' if active else 'expired_permit_file','mode':mode,'ttl_seconds':max(0,math.ceil(expires-now)),'voice_connected':'not established by permit file'}
    if mode==SILENT_MODE:out['transport_scope']='owner microphone to Dot; private replies, no public egress permitted by mode'
    if mode==LEASE_MODE:out.update({'ttl_kind':'absolute hard permit expiry','idle_lease_state':'not observable from permit file; no renewal or current connection established'})
    return out

class BridgeStore:
    def __init__(self,root,clock=time.time):
        self.root=Path(root).resolve(strict=True);self.clock=clock
        if not self.root.is_dir():raise Denied('Explicit state directory required')
        self.arm=self.root/'permit.json';self.presence=self.root/'presence.json'
    def arm_status(self):
        try:return arm_summary(regular_read(self.arm,MAX_ARM),self.clock())
        except FileNotFoundError:return {'state':'no_permit_file','voice_connected':'not established'}
        except (OSError,ValueError,TypeError,UnicodeError):return {'state':'unreadable_or_invalid_permit','voice_connected':'not established'}
    def status(self):
        try:
            p=parse_obj(regular_read(self.presence,4096));
            if set(p)!={'heartbeat','mode'}:raise Denied('Expected exact sanitized presence metadata')
            hb=p.get('heartbeat');age=self.clock()-hb if type(hb) in (int,float) and math.isfinite(hb) else math.inf
            mode=p.get('mode');mode=mode if mode in {'online','connecting','failed','paused','disconnected'} else 'unknown'
            presence={'state':mode if 0<=age<=MAX_PRESENCE_AGE else 'stale_or_unknown','heartbeat_age_seconds':round(age,2) if math.isfinite(age) and age>=0 else None,'scope':'supplied presence metadata only; not voice connection'}
        except (OSError,ValueError,TypeError,UnicodeError):presence={'state':'unavailable','scope':'supplied presence metadata only; not voice connection'}
        return {'presence':presence,'voice_permit':self.arm_status(),'local_model':False,'native_dot_connector':False,'scope':'explicit sanitized state directory only; no live Discord/API check'}
EMPTY={'type':'object','properties':{},'required':[],'additionalProperties':False}
TOOLS=[{'name':n,'description':d,'inputSchema':EMPTY,'annotations':{'readOnlyHint':True,'openWorldHint':False}} for n,d in [
    ('bridge_status','Read redacted supplied state; not live voice proof'),('capability_catalog','Describe staged and reported capabilities'),('release_health','Check package-byte integrity; not operational proof')]]
def result(value,error=False):return {'content':[{'type':'text','text':json.dumps(value,ensure_ascii=False,separators=(',',':'))}],'structuredContent':value,'isError':error}
def response(i,r):return {'jsonrpc':'2.0','id':i,'result':r}
def failure(i,code,message):return {'jsonrpc':'2.0','id':i,'error':{'code':code,'message':message}}
class Server:
    def __init__(self,store=None,allow_stop=False):
        if store is None or allow_stop:raise Denied('Explicit fixture store required; mutation absent')
        self.store=store;self.allow_stop=False;self.initialized=False;self.negotiated=False
    def dispatch(self,m):
        if not isinstance(m,dict) or m.get('jsonrpc')!='2.0' or not isinstance(m.get('method'),str):return failure(m.get('id') if isinstance(m,dict) else None,-32600,'Invalid Request')
        method=m['method'];i=m.get('id');params=m.get('params',{})
        if 'id' not in m:
            if method=='notifications/initialized' and self.negotiated:self.initialized=True
            return None
        if not isinstance(i,(str,int)) or isinstance(i,bool):return failure(None,-32600,'Invalid ID')
        if not isinstance(params,dict):return failure(i,-32602,'Invalid params')
        if method=='initialize':
            if self.negotiated:return failure(i,-32600,'Already initialized')
            version=params.get('protocolVersion')
            if not isinstance(version,str):return failure(i,-32602,'Protocol version required')
            self.negotiated=True;return response(i,{'protocolVersion':version if version in VERSIONS else '2025-11-25','capabilities':{'tools':{'listChanged':False}},'serverInfo':{'name':'roomline-readonly','version':'2.1.0'}})
        if method=='ping':return response(i,{})
        if not self.initialized:return failure(i,-32002,'Initialize first')
        return failure(i,-32601,'Method not found')
def serve(server):
    stream=sys.stdin.buffer
    while True:
        line=stream.readline(MAX_LINE+1)
        if not line:break
        if len(line)>MAX_LINE or not line.endswith(b'\n'):
            # Refuse oversize framing instead of attempting to resynchronize through attacker input.
            print(json.dumps(failure(None,-32700,'Invalid or oversized message')),flush=True);break
        try:m=parse_obj(line);out=server.dispatch(m)
        except (ValueError,UnicodeError):out=failure(None,-32700,'Parse error')
        except Exception:out=failure(None,-32603,'Internal error')
        if out is not None:print(json.dumps(out,ensure_ascii=False,separators=(',',':')),flush=True)
