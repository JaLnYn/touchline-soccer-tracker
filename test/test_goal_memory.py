import sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'analysis'))
import cv2
import numpy as np
from goal_memory import GoalMemory,GoalTrack,rectangle_points,box_iou
BOX=[.35,.35,.6,.6]
class GoalMemoryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        rng=np.random.default_rng(12)
        cls.reference=cv2.resize(rng.integers(0,256,(135,240),dtype=np.uint8),(960,540),interpolation=cv2.INTER_LINEAR)
        cv2.rectangle(cls.reference,(336,189),(576,324),255,3)
    def test_geometric_matching_recovers_goal_after_translation_and_zoom(self):
        memory=GoalMemory();self.assertTrue(memory.remember('a',self.reference,BOX,0))
        matrix=np.float32([[.9,0,45],[0,.9,20]])
        scene=cv2.warpAffine(self.reference,matrix,(960,540))
        found=memory.find(scene)
        self.assertIn('a',found)
        expected=cv2.transform(rectangle_points(BOX).reshape(1,-1,2),matrix).reshape(-1,2)
        self.assertGreater(box_iou(found['a']['points'],expected),.95)
    def test_blank_unrelated_and_duplicate_goal_identities_do_not_auto_match(self):
        memory=GoalMemory();memory.remember('a',self.reference,BOX,0)
        self.assertEqual(memory.find(np.zeros((540,960),np.uint8)),{})
        unrelated=cv2.resize(np.random.default_rng(55).integers(0,256,(135,240),dtype=np.uint8),(960,540))
        self.assertEqual(memory.find(unrelated),{})
        memory.remember('b',self.reference,BOX,1)
        self.assertEqual(memory.find(self.reference),{})
    def test_two_consecutive_matches_are_required_after_loss(self):
        track=GoalTrack('a');candidate={'points':rectangle_points(BOX),'referenceTime':0,'inliers':25}
        track.update(1,None,None,candidate);self.assertEqual(track.state,'confirming')
        track.update(1.5,None,None,candidate);self.assertEqual(track.state,'tracked')
        track.update(2,None,None,None);self.assertEqual(track.state,'searching')
        track.update(5,None,None,candidate);self.assertEqual(track.state,'confirming')
        track.update(5.5,None,None,candidate);self.assertEqual(track.method,'reference_reacquired')
        self.assertEqual(track.reacquisitions[-1]['time'],5.5)
    def test_optical_flow_cannot_drift_indefinitely_without_reference_verification(self):
        track=GoalTrack('a');track.update(0,{'box':BOX},None,None)
        identity=np.float32([[1,0,0],[0,1,0]])
        track.update(.5,None,identity,None);self.assertEqual(track.state,'tracked')
        track.update(1,None,identity,None);self.assertEqual(track.state,'tracked')
        track.update(1.5,None,identity,None);self.assertEqual(track.state,'searching')
if __name__=='__main__':unittest.main()
