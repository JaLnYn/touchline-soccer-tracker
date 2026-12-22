import sys
import unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'analysis'))
from proximity import normalize_goals,build_suggestions,coverage_for_goal
BOX=[.1,.2,.3,.4]
class ProximityTests(unittest.TestCase):
    def test_goals_have_independent_timestamped_marks(self):
        goals=normalize_goals([{'id':'a','anchors':[{'time':20,'box':BOX},{'time':0,'box':BOX}]},{'id':'b','anchors':[{'time':94,'box':BOX}]}],0,300)
        self.assertEqual([a['time'] for a in goals[0]['anchors']],[0,20])
        self.assertEqual(len(normalize_goals(goals,100,200)),2)
        with self.assertRaises(ValueError):normalize_goals([goals[0],goals[0]])
    def test_coverage_waits_for_a_mark_and_recovers_after_a_new_mark(self):
        goal={'id':'a','label':'Goal A','anchors':[{'time':2,'box':BOX},{'time':7,'box':BOX}]}
        frames=[{'time':t,'goals':[{'id':'a','state':state,'nearBalls':[]}]} for t,state in [(0,'waiting_for_mark'),(2,'tracked'),(4,'tracked'),(5,'lost'),(7,'tracked'),(9,'tracked')]]
        coverage=coverage_for_goal(frames,goal,10)
        self.assertEqual(coverage['assessedSeconds'],6)
        self.assertEqual(coverage['segments'],[{'start':2,'end':5},{'start':7,'end':10}])
        self.assertEqual(coverage['losses'],[{'time':5,'reason':'lost'}])
    def test_proposals_do_not_merge_different_goals_or_bridge_lost_tracking(self):
        goals=[{'id':i,'label':'Goal '+i.upper()} for i in ['a','b']]
        def frame(t,a,b):
            return {'time':t,'goals':[{'id':i,'state':state,'nearBalls':[{'confidence':conf}] if conf else []} for i,(state,conf) in zip(['a','b'],[a,b])]}
        frames=[frame(0,('tracked',.4),('tracked',.7)),frame(.5,('lost',0),('tracked',0)),frame(1,('tracked',.4),('tracked',0)),frame(1.5,('tracked',.4),('tracked',0))]
        suggestions=build_suggestions(frames,goals,'practice',0,5)
        self.assertEqual(len(suggestions),2)
        self.assertEqual(suggestions[0]['goalId'],'b')
        self.assertEqual(suggestions[1]['goalId'],'a')
        self.assertEqual(suggestions[1]['ballFrames'],2)
        self.assertTrue(all(s['type'] is None and s['team'] is None for s in suggestions))
if __name__=='__main__':unittest.main()
