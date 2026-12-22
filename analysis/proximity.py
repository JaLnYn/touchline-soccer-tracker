"""Validation and reporting for image-space goal proximity. No ML dependencies."""
import math


def normalize_goals(goals, start=0, end=14400):
    if not isinstance(goals, list) or not 1 <= len(goals) <= 2:
        raise ValueError('Select one or both goal areas.')
    cleaned = []
    seen = set()
    for goal in goals:
        if not isinstance(goal, dict) or goal.get('id') not in ('a', 'b') or goal['id'] in seen:
            raise ValueError('Use distinct Goal A and Goal B selections.')
        seen.add(goal['id'])
        anchors = goal.get('anchors')
        if not isinstance(anchors, list) or not 1 <= len(anchors) <= 40:
            raise ValueError('Each selected goal needs between 1 and 40 marks.')
        result = []
        for anchor in anchors:
            if not isinstance(anchor, dict):
                raise ValueError('Invalid goal mark.')
            time = anchor.get('time')
            box = anchor.get('box')
            if isinstance(time, bool) or not isinstance(time, (int, float)) or not math.isfinite(time) or time < 0 or time > 14400:
                raise ValueError('Invalid goal timestamp.')
            if not isinstance(box, list) or len(box) != 4 or any(isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or v < 0 or v > 1 for v in box):
                raise ValueError('Invalid goal rectangle.')
            if box[2]-box[0] < 0.01 or box[3]-box[1] < 0.01:
                raise ValueError('Draw a larger rectangle around the goal mouth.')
            result.append({'time': time, 'box': box})
        if result:
            result.sort(key=lambda a: a['time'])
            # Last selection at the same instant wins, consistently.
            unique = {a['time']: a for a in result}
            cleaned.append({'id': goal['id'], 'label': 'Goal '+goal['id'].upper(), 'anchors': list(unique.values())})
    if not cleaned:
        raise ValueError('No usable goal references were supplied.')
    return cleaned


def build_suggestions(frames, goals, media_id, start, end):
    suggestions = []
    for goal in goals:
        groups = []
        current = None
        for frame in frames:
            region = next(g for g in frame['goals'] if g['id'] == goal['id'])
            if region['state'] != 'tracked':
                current = None
                continue
            balls = region['nearBalls']
            if not balls:
                continue
            if current is None or frame['time']-current[-1]['time'] > 5 or frame['time']-current[0]['time'] >= 15:
                current = []
                groups.append(current)
            current.append({'time': frame['time'], 'balls': balls})
        for group in groups:
            best = max(group, key=lambda f: max(b['confidence'] for b in f['balls']))
            confidence = max(b['confidence'] for f in group for b in f['balls'])
            if len(group) < 2 and confidence < 0.6:
                continue
            first, last = group[0]['time'], group[-1]['time']
            suggestions.append({
                'id': f"yolo-goalzone-{media_id}-{goal['id']}-{round(first*1000)}",
                'goalId': goal['id'], 'time': best['time'], 'start': max(start, first-3), 'end': min(end, last+3),
                'type': None, 'team': None, 'title': f"Ball near {goal['label']}",
                'evidence': f"Ball detections near {goal['label']} in {len(group)} sampled frames. Proximity alone does not establish a shot or goal.",
                'ballFrames': len(group), 'detectorConfidence': confidence, 'source': 'local-yolo',
            })
    return sorted(suggestions, key=lambda s: (s['time'], s['goalId']))


def coverage_for_goal(frames, goal, end):
    segments = []
    active = None
    losses = []
    near_frames = 0
    for frame in frames:
        state = next(g for g in frame['goals'] if g['id'] == goal['id'])
        if state['state'] == 'tracked':
            near_frames += bool(state['nearBalls'])
            if active is None:
                active = frame['time']
        else:
            if active is not None:
                segments.append({'start': active, 'end': frame['time']})
                losses.append({'time': frame['time'], 'reason': state['state']})
                active = None
    if active is not None:
        segments.append({'start': active, 'end': end})
    return {'id': goal['id'], 'label': goal['label'], 'marks': len(goal['anchors']), 'segments': segments,
            'assessedSeconds': round(sum(s['end']-s['start'] for s in segments), 2),
            'nearFrames': near_frames, 'losses': losses}
