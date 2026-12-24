"""Optional workroom read-only MCP adapter.

The operator configures an explicit workroom directory and separately retained trust directory. A model
cannot select paths, write state, execute actions, start calls or send messages.
The fixed Node verifier performs the state verification on every tool call.
"""
from __future__ import annotations
import json, shutil, subprocess, stat
from pathlib import Path

BASE=Path(__file__).resolve().parent
QUERIES={
    'workroom_summary':'summary',
    'workroom_decisions':'decisions',
    'workroom_artifacts':'artifacts',
    'workroom_handoffs':'handoffs',
    'workroom_provenance':'provenance',
}

class WorkroomDenied(ValueError):pass

def workroom_root(value):
    path=Path(value)
    try:
        entry=path.lstat()
        if not stat.S_ISDIR(entry.st_mode) or getattr(entry,'st_file_attributes',0)&0x400:
            raise WorkroomDenied('Explicit ordinary workroom directory required')
        root=path.resolve(strict=True)
        # Disallow an indirect symlink/reparse point in an ancestor as well.
        if path.absolute()!=root:
            raise WorkroomDenied('Workroom directory must not transit links or relative parent traversals')
        return root
    except (OSError,TypeError):
        raise WorkroomDenied('Explicit readable workroom directory required') from None

def query_workroom(root,trust,name,record_digest=None):
    if name not in QUERIES:raise WorkroomDenied('Unknown workroom query')
    node=shutil.which('node')
    if not node:raise WorkroomDenied('Trusted Node runtime unavailable')
    script=BASE.parent/'tools'/'workroom-read.cjs'
    if not script.is_file() or script.is_symlink():raise WorkroomDenied('Fixed workroom verifier missing')
    if name=='workroom_provenance':
        if not isinstance(record_digest,str) or len(record_digest)!=64 or any(ch not in '0123456789abcdef' for ch in record_digest):raise WorkroomDenied('Exact public record digest required')
    elif record_digest is not None:raise WorkroomDenied('Unexpected record digest')
    try:
        # Only the host-selected directory and fixed query enum reach this process.
        done=subprocess.run([node,str(script),'--workroom-dir',str(root),'--workroom-trust',str(trust),QUERIES[name]]+([record_digest] if record_digest is not None else []),
                            capture_output=True,timeout=8,check=False,
                            cwd=BASE,input=b'',
                            creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        if len(done.stdout)>65536 or done.stderr:raise WorkroomDenied('Workroom verifier returned an invalid or oversized result')
        obj=json.loads(done.stdout)
        if not isinstance(obj,dict) or obj.get('query')!=QUERIES[name] or obj.get('readOnly') is not True:
            raise WorkroomDenied('Workroom verifier contract mismatch')
        if done.returncode not in (0,1) or obj.get('ok')!=(done.returncode==0):
            raise WorkroomDenied('Workroom verification failed safely')
        if obj.get('autoDeliver') is not False or obj.get('liveIdentityVerified') is not False or obj.get('privateContentIncluded') is not False:
            raise WorkroomDenied('Workroom verifier scope mismatch')
        return obj
    except (OSError,subprocess.TimeoutExpired,ValueError,TypeError):
        raise WorkroomDenied('Workroom verification failed safely; review the supplied journal and trusted checkpoint offline.') from None
