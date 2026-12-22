"""YOLO ball proximity to one or two goal areas with timestamped re-marking."""
import argparse
import json
import os
from pathlib import Path
import time
from proximity import normalize_goals, build_suggestions, coverage_for_goal
from goal_memory import GoalMemory, GoalTrack, camera_motion, normalized_box

ROOT = Path(__file__).resolve().parents[1]
os.environ.setdefault('YOLO_CONFIG_DIR', str(ROOT / '.cache/ultralytics'))
os.environ.setdefault('MPLCONFIGDIR', str(ROOT / '.cache/matplotlib'))
os.environ.setdefault('YOLO_AUTOINSTALL', 'false')


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--source', required=True)
    p.add_argument('--output', required=True)
    p.add_argument('--start', type=float, default=0)
    p.add_argument('--length', type=float, default=300)
    p.add_argument('--media-id', default='practice')
    p.add_argument('--goals-file', help='JSON array of goals with timestamped rectangle anchors')
    p.add_argument('--goal-box', type=float, nargs=4, help='Legacy: one normalized rectangle at scan start')
    args = p.parse_args()
    import cv2
    import numpy as np
    from ultralytics import YOLO
    cap = cv2.VideoCapture(args.source)
    if not cap.isOpened():
        raise RuntimeError('Could not open the selected recording.')
    duration = cap.get(cv2.CAP_PROP_FRAME_COUNT) / cap.get(cv2.CAP_PROP_FPS)
    end = min(duration, args.start + args.length)
    if args.start < 0 or args.length <= 0 or args.length > 600 or end <= args.start:
        raise ValueError('Choose a scan range of up to ten minutes within the recording.')
    raw_goals = json.loads(Path(args.goals_file).read_text()) if args.goals_file else [{'id': 'a', 'anchors': [{'time': args.start, 'box': args.goal_box}]}]
    goals = normalize_goals(raw_goals, args.start, end)
    memory=GoalMemory()
    for goal in goals:
        for anchor in goal['anchors']:
            if anchor['time']>=duration:
                raise ValueError('A goal reference falls outside this recording.')
            cap.set(cv2.CAP_PROP_POS_MSEC,anchor['time']*1000)
            ok,reference=cap.read()
            if not ok:raise RuntimeError('Could not read a goal reference frame.')
            memory.remember(goal['id'],cv2.cvtColor(cv2.resize(reference,(960,540)),cv2.COLOR_BGR2GRAY),anchor['box'],anchor['time'])
    if not memory.references:
        raise ValueError('Goal references have too little detail. Mark the goal with some surrounding background visible.')
    tracks={g['id']:GoalTrack(g['id']) for g in goals}
    times={round(args.start+i*.5,6) for i in range(int((end-args.start)*2)+1) if args.start+i*.5<end}
    times.update(a['time'] for g in goals for a in g['anchors'] if args.start<=a['time']<end)
    times=sorted(times)
    model = YOLO(str(ROOT / '.cache/models/yolo11n.pt'))
    started = time.perf_counter()
    frames = []
    previous_gray = None
    previous_people = []
    for index, t in enumerate(times):
        cap.set(cv2.CAP_PROP_POS_MSEC, t*1000)
        ok, frame = cap.read()
        if not ok:
            raise RuntimeError(f'Could not decode the recording at {t:.2f} seconds; scan stopped without reporting unprocessed time as covered.')
        gray = cv2.cvtColor(cv2.resize(frame, (960, 540)), cv2.COLOR_BGR2GRAY)
        transform=camera_motion(previous_gray,gray,previous_people)
        matches=memory.find(gray)
        for goal in goals:
            anchor=next((a for a in goal['anchors'] if abs(a['time']-t)<0.000001),None)
            tracks[goal['id']].update(t,anchor,transform,matches.get(goal['id']))
        result = model.predict(frame,classes=[0,32],imgsz=960,conf=0.15,device='cpu',verbose=False)[0]
        balls=[]
        previous_people=[]
        for cls,confidence,box in zip(result.boxes.cls.tolist(),result.boxes.conf.tolist(),result.boxes.xyxy.tolist()):
            if int(cls)==0:
                previous_people.append([box[0]*960/frame.shape[1],box[1]*540/frame.shape[0],box[2]*960/frame.shape[1],box[3]*540/frame.shape[0]])
            elif int(cls)==32:
                balls.append({'confidence':round(confidence,3),'box':[round(x,1) for x in box]})
        regions=[]
        for goal in goals:
            track=tracks[goal['id']]
            goal_box=normalized_box(track.points) if track.state=='tracked' else None
            nearby=[]
            if goal_box:
                gx1,gy1,gx2,gy2=goal_box
                width,height=gx2-gx1,gy2-gy1
                for ball in balls:
                    bx=(ball['box'][0]+ball['box'][2])/2/frame.shape[1]
                    by=(ball['box'][1]+ball['box'][3])/2/frame.shape[0]
                    if ball['confidence']>=0.25 and gx1-width*2<=bx<=gx2+width*2 and gy1-height*3<=by<=gy2+height*3:
                        nearby.append(ball)
            match=track.match_info
            regions.append({'id':goal['id'],'label':goal['label'],'state':track.state,'goalBox':goal_box,'nearBalls':nearby,
                            'trackingMethod':track.method,'referenceMatch':{k:match[k] for k in ['inliers','matches','inlierRatio','medianError','referenceTime']} if match else None})
        frames.append({'time':round(t,6),'people':len(previous_people),'balls':balls,'goals':regions})
        previous_gray=gray
        if (index+1)%40==0:
            print(json.dumps({'progress':{'processed':index+1,'total':len(times),'time':t}}),flush=True)
    cap.release()
    coverage=[coverage_for_goal(frames,g,end) for g in goals]
    for item in coverage:
        item['autoAcquisitions']=tracks[item['id']].reacquisitions
        item['reacquisitions']=[r for r in item['autoAcquisitions'] if r['kind']=='reference_reacquired']
    assessed_seconds=0
    for index,f in enumerate(frames):
        next_time=frames[index+1]['time'] if index+1<len(frames) else end
        if any(g['state']=='tracked' for g in f['goals']):
            assessed_seconds += next_time-f['time']
    report={'version':3,'mediaId':args.media_id,'status':'complete',
            'method':'Local YOLO11n ball detection with geometrically verified goal-reference matching, two-frame automatic reacquisition, and short optical-flow bridges.',
            'referenceQuality':memory.reference_info,
            'goalCalibrations':goals,'coverage':{'start':args.start,'end':end,'sampledFrames':len(frames),'fps':2,'audioAnalyzed':False},
            'goalCoverage':coverage,
            'summary':{'wallSeconds':round(time.perf_counter()-started,2),'apiCalls':0,'apiCostUsd':0,'framesWithBall':sum(bool(f['balls']) for f in frames),
                       'nearGoalFrames':sum(any(g['nearBalls'] for g in f['goals']) for f in frames),
                       'goalTrackedFrames':sum(any(g['state']=='tracked' for g in f['goals']) for f in frames),
                       'autoReacquisitions':sum(len(g['reacquisitions']) for g in coverage),'assessedSeconds':round(assessed_seconds,2),'unassessedSeconds':round(max(0,end-args.start-assessed_seconds),2)},
            'limitations':'Image-space proximity is approximate, not physical distance. Goal mouths are user-marked references. The detector searches for their distinctive background and goal features throughout the selected range, including before reference timestamps. Reacquisition requires geometric support and two consecutive matches; uncertain matches are not counted. Tracking and matching may still fail or drift; unmatched intervals are unknown, not zero-activity evidence. No goal, shot, assist, corner or foul classifier is trained.',
            'suggestions':build_suggestions(frames,goals,args.media_id,args.start,end),'frames':frames}
    output=Path(args.output)
    output.parent.mkdir(parents=True,exist_ok=True)
    temporary=output.with_suffix('.tmp')
    temporary.write_text(json.dumps(report,indent=2)+'\n')
    temporary.replace(output)
    print(json.dumps({'summary':report['summary'],'suggestions':len(report['suggestions']),'output':str(output)}),flush=True)


if __name__=='__main__':
    main()
