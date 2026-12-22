"""Exercise goal reacquisition without running YOLO or changing saved app results."""
import argparse,json,cv2,numpy as np,time
from pathlib import Path
from goal_memory import GoalMemory,GoalTrack,camera_motion,normalized_box
p=argparse.ArgumentParser();p.add_argument('--source',required=True);p.add_argument('--goals-file',required=True);p.add_argument('--output',required=True);p.add_argument('--start',type=float,default=0);p.add_argument('--end',type=float,default=300);args=p.parse_args()
goals=json.loads(Path(args.goals_file).read_text());cap=cv2.VideoCapture(args.source);memory=GoalMemory()
for goal in goals:
 for anchor in goal['anchors']:
  cap.set(cv2.CAP_PROP_POS_MSEC,anchor['time']*1000);ok,image=cap.read()
  if ok:memory.remember(goal['id'],cv2.cvtColor(cv2.resize(image,(960,540)),cv2.COLOR_BGR2GRAY),anchor['box'],anchor['time'])
tracks={g['id']:GoalTrack(g['id']) for g in goals};previous=None;frames=[];started=time.perf_counter()
for index,t in enumerate(np.arange(args.start,args.end,.5)):
 cap.set(cv2.CAP_PROP_POS_MSEC,float(t)*1000);ok,image=cap.read()
 if not ok:break
 gray=cv2.cvtColor(cv2.resize(image,(960,540)),cv2.COLOR_BGR2GRAY);transform=camera_motion(previous,gray,[]);matches=memory.find(gray)
 for goal in goals:
  anchor=next((a for a in goal['anchors'] if abs(a['time']-t)<.001),None)
  tracks[goal['id']].update(float(t),anchor,transform,matches.get(goal['id']))
 frames.append({'time':float(t),'goals':[{'id':g,'state':track.state,'method':track.method,'box':normalized_box(track.points) if track.state=='tracked' else None,'inliers':track.match_info['inliers'] if track.match_info else None} for g,track in tracks.items()]})
 previous=gray
 if (index+1)%80==0:print(f'Checked {index+1} frames',flush=True)
report={'references':memory.reference_info,'seconds':round(time.perf_counter()-started,2),'trackedFrames':{g:sum(next(r for r in f['goals'] if r['id']==g)['state']=='tracked' for f in frames) for g in tracks},'acquisitions':{g:tr.reacquisitions for g,tr in tracks.items()},'frames':frames}
Path(args.output).write_text(json.dumps(report,indent=2)+'\n');print(json.dumps({k:v for k,v in report.items() if k!='frames'},indent=2))
