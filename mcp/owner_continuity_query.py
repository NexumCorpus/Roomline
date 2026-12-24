"""Fixed host-approved owner continuity metadata queries; no native-memory/action API."""
from __future__ import annotations
import json, shutil, subprocess
from pathlib import Path
from workroom_query import workroom_root

BASE=Path(__file__).resolve().parent
QUERIES={'owner_continuity_scope_status':'scope-status','owner_continuity_resume_status':'resume-status'}
SAFETY={'readOnly':True,'privateContentReturned':False,'nativeMemoryAccessed':False,'sourceIdentityVerifiedHere':False,'actionAuthorityGranted':False,'disclosureAuthorized':False,'canExecute':False}

class ContinuityDenied(ValueError):pass

def owner_root(value):
    try:return workroom_root(value)
    except ValueError:raise ContinuityDenied('Explicit ordinary owner continuity directory required') from None

def query_owner_continuity(store,trust,name):
    if name not in QUERIES:raise ContinuityDenied('Unknown continuity query')
    node=shutil.which('node');script=BASE.parent/'tools'/'owner-continuity-read.cjs'
    if not node or not script.is_file() or script.is_symlink():raise ContinuityDenied('Fixed local continuity verifier unavailable')
    try:
        done=subprocess.run([node,str(script),'--store-dir',str(store),'--trust-dir',str(trust),QUERIES[name]],cwd=BASE,input=b'',capture_output=True,timeout=8,check=False,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        if len(done.stdout)>8192 or done.stderr or done.returncode not in (0,1):raise ContinuityDenied('Continuity verifier refused')
        obj=json.loads(done.stdout)
        if not isinstance(obj,dict) or obj.get('schema')!='roomline.owner-continuity-query.v1' or obj.get('ok')!=(done.returncode==0) or any(obj.get(k) is not v for k,v in SAFETY.items()):raise ContinuityDenied('Continuity verifier scope mismatch')
        return obj
    except (OSError,ValueError,TypeError,subprocess.TimeoutExpired):
        raise ContinuityDenied('Continuity verification unavailable; review the explicitly approved checkpoint offline.') from None
