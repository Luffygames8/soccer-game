"""Optional local check. Report project configuration and observed subagent model IDs only."""
import argparse,json,re
from pathlib import Path
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('session',nargs='?',type=Path,help='Explicit local Claude session directory containing subagents/')
args=parser.parse_args()
root=Path(__file__).resolve().parents[1]
print('Configured main default:',json.loads((root/'settings.json').read_text()).get('model','unspecified'))
agents={}
for p in sorted((root/'agents').glob('*.md')):
 fields=dict(re.findall(r'^(name|model):[ ]*([a-z0-9-]+)[ ]*$',p.read_text(),re.M))
 if 'name' in fields: agents[fields['name']]=fields.get('model','unspecified')
for role,alias in agents.items():print('Configured',role,alias)
if not args.session:
 print('Observed models unverified. Supply a session directory for a local check.')
 raise SystemExit
runs=sorted((args.session/'subagents').glob('agent-*.jsonl'))
if not runs:print('No matching transcript files. Observed models unverified.')
for n,p in enumerate(runs,1):
 role='unknown'
 try:
  meta=json.loads(p.with_suffix('.meta.json').read_text())
  if isinstance(meta,dict) and meta.get('agentType') in agents:role=meta['agentType']
 except (OSError,ValueError):pass
 models=set()
 try:
  with p.open(encoding='utf-8',errors='replace') as f:
   for line in f:
    try: event=json.loads(line)
    except ValueError:continue
    if not isinstance(event,dict) or event.get('type')!='assistant':continue
    msg=event.get('message')
    model=msg.get('model') if isinstance(msg,dict) else None
    if isinstance(model,str) and re.fullmatch(r'claude-[A-Za-z0-9._-]{1,100}',model):models.add(model)
 except OSError:pass
 print('Run',n,role,', '.join(sorted(models)) or 'unverified')
