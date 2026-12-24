"""Opt-in fixed metadata-only roaming plan, no live room or audio effects."""
from __future__ import annotations
import json,shutil,subprocess
from pathlib import Path
from workroom_query import workroom_root

BASE=Path(__file__).resolve().parent
TOOL='room_transition_plan'
SAFETY={'readOnly':True,'privateContentIncluded':False,'contextCarry':False,'canExecute':False,'autoTransmit':False,'autoJoin':False,'autoDeliver':False,'mediaAuthorityGranted':False,'liveIdentityVerified':False}
class RoamingDenied(ValueError):pass

def roaming_root(value):
    try:return workroom_root(value)
    except ValueError:raise RoamingDenied('Explicit ordinary roaming bundle or trust directory required') from None

def query_transition(bundle,trust):
    node=shutil.which('node');script=BASE.parent/'tools'/'roaming-read.cjs'
    if not node or not script.is_file() or script.is_symlink():raise RoamingDenied('Fixed local roaming verifier unavailable')
    try:
        p=subprocess.run([node,str(script),'--bundle-dir',str(bundle),'--trust-dir',str(trust)],cwd=BASE,input=b'',capture_output=True,timeout=8,check=False,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        if len(p.stdout)>8192 or p.stderr or p.returncode not in (0,1):raise RoamingDenied('Roaming verifier refused')
        value=json.loads(p.stdout)
        if not isinstance(value,dict) or value.get('ok')!=(p.returncode==0) or any(value.get(k) is not v for k,v in SAFETY.items()):raise RoamingDenied('Roaming verifier scope mismatch')
        return value
    except (OSError,ValueError,TypeError,subprocess.TimeoutExpired):
        raise RoamingDenied('Roaming verification unavailable; review fresh signed host metadata offline.') from None
