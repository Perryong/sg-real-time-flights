import {useCallback,useEffect,useMemo,useState} from 'react';
import {historyFrames,type RadarFrame} from '../data/weather';
import {rainViewerUnavailable,type RadarMapFrame} from '../data/rainviewer';
import type {WeatherRegionId} from '../data/regions';
import type {RainViewerTimeline} from './useRainViewer';
import {useWeatherLayer} from './useWeather';

interface PlaybackState {
 session:{scope:WeatherRegionId|null};
 mode:'live'|'history';
 playing:boolean;
 selectedAt:number|null;
 displayed:{at:number;url:string;historical:boolean}|null;
 failedImage:{url:string;revision:object|null}|null;
 missing:ReadonlySet<string>;
}
const initialState=(scope:WeatherRegionId|null):PlaybackState=>({
 session:{scope},mode:'live',playing:false,selectedAt:null,displayed:null,failedImage:null,missing:new Set(),
});
const emptyFrames:RadarMapFrame[]=[];

export function useRadarPlayback(enabled:boolean,liveFrame:RadarFrame|null,now:number,region:WeatherRegionId='singapore',rainViewer:RainViewerTimeline|null=null){
 const scope=enabled?region:null;
 const malaysia=region!=='singapore';
 let [state,setState]=useState(()=>initialState(scope));
 if(state.session.scope!==scope){
  state=initialState(scope);
  setState(state);
 }
 const {session,mode,playing,selectedAt,displayed,failedImage,missing}=state;
 const [visible,setVisible]=useState(()=>document.visibilityState!=='hidden');
 const history=useWeatherLayer('radar_history',enabled&&!malaysia&&mode==='history');
 const data=history.phase==='ready'&&history.data.layer==='radar_history'?history.data:null;
 const second=Math.floor(now);
 const candidates=useMemo(()=>{
  if(malaysia)return rainViewer?.phase==='ready'?rainViewer.frames:emptyFrames;
  return data?historyFrames(data,second):emptyFrames;
 },[malaysia,rainViewer,data,second]);
 const frames=useMemo(()=>missing.size?candidates.filter(frame=>!missing.has(frame.url)):candidates,[candidates,missing]);
 const selectedIndex=selectedAt===null?-1:frames.findIndex(frame=>frame.observed_at===selectedAt);
 const index=selectedIndex>=0?selectedIndex:frames.reduce((closest,frame,i)=>{
  if(selectedAt===null)return closest;
  return Math.abs(frame.observed_at-selectedAt)<Math.abs(frames[closest].observed_at-selectedAt)?i:closest;
 },0);
 const current=malaysia?frames.at(-1)??null:liveFrame;
 const desired=enabled?(mode==='history'?frames[index]??null:current):null;
 const revision=malaysia&&rainViewer?.phase==='ready'?rainViewer.revision:null;
 const imageError=!!desired&&failedImage?.url===desired.url&&failedImage.revision===revision;
 const frame=imageError?null:desired;
 const desiredUrl=desired?.url;
 const onReady=useCallback((at:number|null)=>setState(previous=>{
  if(previous.session!==session)return previous;
  const shown=at!==null&&desiredUrl?{at,url:desiredUrl,historical:mode==='history'}:null;
  if(previous.displayed?.at===shown?.at&&previous.displayed?.url===shown?.url&&previous.displayed?.historical===shown?.historical)return previous;
  return {...previous,displayed:shown};
 }),[session,mode,desiredUrl]);
 const onError=useCallback((reason?:'missing')=>setState(previous=>{
  if(previous.session!==session||!desired)return previous;
  if(!malaysia||reason!=='missing')return {...previous,failedImage:{url:desired.url,revision},playing:false};
  const remaining=frames.filter(candidate=>candidate.url!==desired.url);
  const absent=new Set(candidates.filter(candidate=>candidate.url===desired.url||previous.missing.has(candidate.url)).map(candidate=>candidate.url));
  const next=remaining.find(candidate=>candidate.observed_at>desired.observed_at)??remaining[0];
  return {...previous,missing:absent,selectedAt:mode==='history'?next?.observed_at??null:null,playing:previous.playing&&remaining.length>1};
 }),[session,malaysia,mode,desiredUrl,desired?.observed_at,frames,candidates,revision]);
 const nearestAt=frames[index]?.observed_at??null;
 useEffect(()=>{
  if(mode==='history'&&selectedIndex<0)setState(previous=>
   previous.session===session&&(previous.playing||previous.selectedAt!==nearestAt)
    ?{...previous,selectedAt:nearestAt,playing:false}:previous);
 },[mode,selectedIndex,nearestAt,session]);
 useEffect(()=>{
  const change=()=>{
   const shown=document.visibilityState!=='hidden';
   setVisible(shown);
   if(!shown)setState(previous=>previous.playing?{...previous,playing:false}:previous);
  };
  document.addEventListener('visibilitychange',change);return()=>document.removeEventListener('visibilitychange',change);
 },[]);
 const nextAt=frames.length>1?frames[(index+1)%frames.length].observed_at:null;
 const loaded=frame!==null&&displayed!==null&&displayed.at===frame.observed_at&&displayed.url===frame.url;
 useEffect(()=>{
  if(!enabled||mode!=='history'||!playing||!visible||!loaded||nextAt===null)return;
  const timer=setTimeout(()=>setState(previous=>previous.session===session?{...previous,selectedAt:nextAt}:previous),2000);
  return()=>clearTimeout(timer);
 },[enabled,mode,playing,visible,loaded,nextAt,displayed?.at,session]);
 const enter=()=>{if(enabled)setState(previous=>({...previous,mode:'history',selectedAt:null,playing:false,failedImage:null}));};
 const returnLive=()=>setState(previous=>({...previous,mode:'live',selectedAt:null,playing:false,failedImage:null}));
 const seek=(i:number)=>{if(Number.isInteger(i)&&frames[i])setState(previous=>({...previous,selectedAt:frames[i].observed_at,playing:false}));};
 const togglePlay=()=>{
  if(playing||(enabled&&visible&&mode==='history'&&frames.length>1&&loaded))setState(previous=>({...previous,playing:!previous.playing}));
 };
 const source=malaysia?'rainviewer':'mss';
 let historyStatus:string;
 if(mode==='live')historyStatus='Returning to live radar…';
 else if(imageError)historyStatus=malaysia?rainViewerUnavailable:'Selected image unavailable. Choose another frame or return to live.';
 else if(malaysia){
  historyStatus=rainViewer?.phase!=='ready'?rainViewer?.message??rainViewerUnavailable:
   !frames.length?rainViewerUnavailable:!loaded?'Loading selected frame…':`${frames.length} ${frames.length===1?'frame':'frames'} available`;
 }else if(history.phase!=='ready')historyStatus=history.message;
 else if(!frames.length)historyStatus='No usable images in this hour. Waiting for an update.';
 else if(!loaded)historyStatus='Loading selected frame…';
 else historyStatus=data?.message??(data?.state==='stale'?'Cached history · updates delayed':`${frames.length}/13 frames available${frames.length<13?' · missing frames omitted':''}`);
 const liveStatus=imageError?rainViewerUnavailable:
  !current&&rainViewer?.phase!=='loading'?rainViewerUnavailable:'Loading radar…';
 return {source,mode,playing,frames,index,frame,displayedAt:displayed?.at??null,loaded,imageError,historyStatus,liveStatus,
  enter,returnLive,seek,togglePlay,onReady,onError,showHistoryBanner:enabled&&(mode==='history'||displayed?.historical===true)};
}
export type RadarPlayback=ReturnType<typeof useRadarPlayback>;
