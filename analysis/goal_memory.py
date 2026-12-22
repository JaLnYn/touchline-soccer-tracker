"""Re-find user-marked goals by distinctive surrounding image features.

No semantic goal recognition: geometric matching to a marked reference. Repeated
net/post patterns alone are insufficient; background support is mandatory.
"""
import cv2
import numpy as np

SIZE=(960,540)


def rectangle_points(box):
    x1,y1,x2,y2=box
    return np.float32([[x1*960,y1*540],[x2*960,y1*540],[x2*960,y2*540],[x1*960,y2*540]])


def normalized_box(points):
    minimum,maximum=points.min(axis=0),points.max(axis=0)
    return [float(minimum[0]/960),float(minimum[1]/540),float(maximum[0]/960),float(maximum[1]/540)]


def box_iou(a,b):
    aa,bb=normalized_box(a),normalized_box(b)
    overlap=max(0,min(aa[2],bb[2])-max(aa[0],bb[0]))*max(0,min(aa[3],bb[3])-max(aa[1],bb[1]))
    area_a=(aa[2]-aa[0])*(aa[3]-aa[1]);area_b=(bb[2]-bb[0])*(bb[3]-bb[1])
    return overlap/max(1e-9,area_a+area_b-overlap)


def visible(points):
    if points is None or not np.isfinite(points).all():return False
    box=normalized_box(points)
    return box[0]>=0 and box[1]>=0 and box[2]<=1 and box[3]<=1 and box[2]-box[0]>.012 and box[3]-box[1]>.012


def camera_motion(previous,gray,people):
    if previous is None:return None
    mask=np.full_like(previous,255)
    for person in people:
        x1,y1,x2,y2=map(int,person)
        cv2.rectangle(mask,(max(0,x1-5),max(0,y1-5)),(min(959,x2+5),min(539,y2+5)),0,-1)
    points=cv2.goodFeaturesToTrack(previous,maxCorners=500,qualityLevel=.01,minDistance=8,mask=mask)
    if points is None or len(points)<12:return None
    moved,status,_=cv2.calcOpticalFlowPyrLK(previous,gray,points,None,winSize=(31,31),maxLevel=4)
    if moved is None:return None
    good=status.flatten()==1
    if good.sum()<12:return None
    affine,inliers=cv2.estimateAffinePartial2D(points[good],moved[good],method=cv2.RANSAC,ransacReprojThreshold=3)
    if affine is None or inliers is None or inliers.mean()<.6 or not .75<float(np.linalg.norm(affine[:,0]))<1.33:return None
    return affine


class GoalMemory:
    def __init__(self):
        self.sift=cv2.SIFT_create(nfeatures=3000,contrastThreshold=.025)
        self.matcher=cv2.BFMatcher(cv2.NORM_L2)
        self.references={}
        self.reference_info=[]

    def features(self,gray):
        keypoints,descriptors=self.sift.detectAndCompute(gray,None)
        points=np.float32([k.pt for k in keypoints]) if keypoints else np.empty((0,2),np.float32)
        return points,descriptors

    def remember(self,goal_id,gray,box,time):
        corners=rectangle_points(box)
        x1,y1,x2,y2=[box[i]*SIZE[i%2] for i in range(4)]
        width,height=x2-x1,y2-y1
        left=max(0,int(x1-max(width,70)));right=min(960,int(x2+max(width,70)))
        top=max(0,int(y1-max(height*2,65)));bottom=min(540,int(y2+max(height*1.2,40)))
        mask=np.zeros_like(gray);mask[top:bottom,left:right]=255
        keypoints,descriptors=self.sift.detectAndCompute(gray,mask)
        points=np.float32([k.pt for k in keypoints]) if keypoints else np.empty((0,2),np.float32)
        info={'goalId':goal_id,'time':time,'features':len(points),'usable':len(points)>=18}
        self.reference_info.append(info)
        if not info['usable']:return False
        self.references.setdefault(goal_id,[]).append({'time':time,'points':points,'descriptors':descriptors,'corners':corners,'context':[left,top,right,bottom],'box':box})
        return True

    def match_one(self,reference,scene_points,scene_descriptors):
        if scene_descriptors is None or len(scene_points)<18:return None
        pairs=self.matcher.knnMatch(reference['descriptors'],scene_descriptors,k=2)
        ratio=[m for pair in pairs if len(pair)==2 for m,n in [pair] if m.distance<.72*n.distance and m.distance<300]
        if len(ratio)<14:return None
        # Mutual matching removes many repeated white-net and tree textures.
        reverse=self.matcher.match(scene_descriptors,reference['descriptors'])
        reverse_map={m.queryIdx:m.trainIdx for m in reverse}
        good=[m for m in ratio if reverse_map.get(m.trainIdx)==m.queryIdx]
        if len(good)<14:return None
        source=np.float32([reference['points'][m.queryIdx] for m in good])
        target=np.float32([scene_points[m.trainIdx] for m in good])
        homography,inliers=cv2.findHomography(source,target,cv2.RANSAC,3.0)
        if homography is None or inliers is None:return None
        supported=inliers.ravel().astype(bool);count=int(supported.sum());fraction=count/len(good)
        if count<14 or fraction<.5:return None
        reference_inliers=source[supported]
        x1,y1,x2,y2=[reference['box'][i]*SIZE[i%2] for i in range(4)]
        outside=((reference_inliers[:,0]<x1)|(reference_inliers[:,0]>x2)|(reference_inliers[:,1]<y1)|(reference_inliers[:,1]>y2))
        if int(outside.sum())<8:return None
        left,top,right,bottom=reference['context']
        spread=reference_inliers.max(axis=0)-reference_inliers.min(axis=0)
        hull_area=cv2.contourArea(cv2.convexHull(reference_inliers))
        if spread[0]<(right-left)*.35 or spread[1]<(bottom-top)*.25 or hull_area<(right-left)*(bottom-top)*.07:return None
        projected=cv2.perspectiveTransform(reference['corners'].reshape(1,-1,2),homography).reshape(-1,2)
        if not visible(projected) or not cv2.isContourConvex(projected.astype(np.float32)) or cv2.contourArea(projected,oriented=True)*cv2.contourArea(reference['corners'],oriented=True)<=0:return None
        area=cv2.contourArea(projected)
        original_area=cv2.contourArea(reference['corners'])
        if not .2<area/max(1,original_area)<5:return None
        before=normalized_box(reference['corners']);after=normalized_box(projected)
        original_ratio=(before[2]-before[0])/(before[3]-before[1])
        new_ratio=(after[2]-after[0])/(after[3]-after[1])
        if not .65<new_ratio/original_ratio<1.55:return None
        reprojection=cv2.perspectiveTransform(source[supported].reshape(1,-1,2),homography).reshape(-1,2)
        error=float(np.median(np.linalg.norm(reprojection-target[supported],axis=1)))
        if error>2.5:return None
        return {'points':projected,'inliers':count,'matches':len(good),'inlierRatio':round(fraction,3),'medianError':round(error,3),'referenceTime':reference['time'],'score':count*fraction}

    def find(self,gray):
        points,descriptors=self.features(gray)
        found={}
        for goal_id,references in self.references.items():
            choices=[match for ref in references if (match:=self.match_one(ref,points,descriptors)) is not None]
            if choices:found[goal_id]=max(choices,key=lambda m:m['score'])
        # The same rectangle cannot independently establish both goal identities.
        if 'a' in found and 'b' in found and box_iou(found['a']['points'],found['b']['points'])>.4:
            a,b=found['a']['score'],found['b']['score']
            if max(a,b)/max(1,min(a,b))<1.6:return {}
            del found['b' if a>b else 'a']
        return found


class GoalTrack:
    def __init__(self,goal_id):
        self.goal_id=goal_id
        self.points=None
        self.state='searching'
        self.pending=None
        self.pending_time=None
        self.last_verified=None
        self.method='searching'
        self.reacquisitions=[]
        self.ever_tracked=False
        self.match_info=None

    def update(self,time,anchor,transform,candidate):
        self.match_info=None
        if anchor is not None:
            self.points=rectangle_points(anchor['box']);self.state='tracked';self.method='manual_mark';self.last_verified=time;self.pending=None;self.ever_tracked=True
            return
        predicted=None
        if self.state=='tracked' and transform is not None and self.points is not None:
            predicted=cv2.transform(self.points.reshape(1,-1,2),transform).reshape(-1,2)
            if not visible(predicted):predicted=None
        if self.state=='tracked' and candidate is not None:
            expectation=predicted if predicted is not None else self.points
            if expectation is not None and box_iou(expectation,candidate['points'])>.25:
                self.points=candidate['points'];self.last_verified=time;self.method='reference_match';self.pending=None;self.match_info=candidate
                return
        if candidate is None and predicted is not None and self.last_verified is not None and time-self.last_verified<=1.0:
            self.points=predicted;self.method='optical_flow_bridge';self.pending=None
            return
        if candidate is not None:
            consistent=self.pending is not None and self.pending_time is not None and time-self.pending_time<=.8 and box_iou(self.pending['points'],candidate['points'])>.25
            if consistent:
                self.points=candidate['points'];self.state='tracked';self.method='reference_reacquired' if self.ever_tracked else 'reference_acquired';self.last_verified=time;self.match_info=candidate;self.pending=None
                self.reacquisitions.append({'time':time,'kind':self.method,'referenceTime':candidate['referenceTime'],'inliers':candidate['inliers']});self.ever_tracked=True
                return
            self.pending=candidate;self.pending_time=time;self.state='confirming';self.method='awaiting_second_match'
            return
        self.state='searching';self.method='searching';self.pending=None
