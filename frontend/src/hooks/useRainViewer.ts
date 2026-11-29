import {useEffect,useMemo,useState} from 'react';
import {loadRainViewerCoverage,loadRainViewerManifest,rainViewerFrames,rainViewerUnavailable,type RainViewerFrame} from '../data/rainviewer';
import type {MalaysiaAirport} from '../data/regions';

export type RainViewerCoverage='checking'|'covered'|'outside'|'error';
export type RainViewerTimeline={phase:'ready';frames:RainViewerFrame[];revision:object}|{phase:'loading'|'error';message:string};

export function useRainViewer(airport:MalaysiaAirport|undefined,enabled:boolean,now:number){
 const [coverageResult,setCoverage]=useState<{airport:MalaysiaAirport;status:RainViewerCoverage}|null>(null);
 const [manifest,setManifest]=useState<Awaited<ReturnType<typeof loadRainViewerManifest>>|null>(null);
 const [failed,setFailed]=useState(false);
 const coverage=coverageResult?.airport===airport?coverageResult?.status??'checking':'checking';
 useEffect(()=>{
  if(!airport)return;
  let cancelled=false,timer:ReturnType<typeof setTimeout>;
  const check=()=>void loadRainViewerCoverage(airport).then(covered=>{
   if(!cancelled)setCoverage({airport,status:covered?'covered':'outside'});
  },()=>{
   if(cancelled)return;
   setCoverage({airport,status:'error'});
   timer=setTimeout(check,120000);
  });
  check();
  return ()=>{cancelled=true;clearTimeout(timer);};
 },[airport]);
 const active=enabled&&coverage==='covered';
 useEffect(()=>{
  if(!active)return;
  let cancelled=false;
  const check=()=>{
   if(document.hidden)return;
   void loadRainViewerManifest().then(frames=>{
    if(!cancelled){setManifest(frames);setFailed(false);}
   },()=>{if(!cancelled)setFailed(true);});
  };
  check();
  const timer=setInterval(check,120000);
  document.addEventListener('visibilitychange',check);
  return ()=>{cancelled=true;clearInterval(timer);document.removeEventListener('visibilitychange',check);};
 },[active]);
 const second=Math.floor(now);
 const timeline=useMemo<RainViewerTimeline>(()=>{
  if(active&&airport&&manifest){
   const frames=rainViewerFrames(manifest,airport,second);
   if(frames.length)return {phase:'ready',frames,revision:manifest};
  }
  return failed||manifest?{phase:'error',message:rainViewerUnavailable}:{phase:'loading',message:'Loading radar…'};
 },[active,airport,manifest,failed,second]);
 return {coverage,timeline};
}
