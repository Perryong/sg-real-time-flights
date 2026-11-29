import {useEffect,useRef,useState} from 'react';
import {weatherUrl} from '../data/hosting';
import {createWeatherPolling,type WeatherGate,type WeatherLoad} from '../data/weatherPolling';
import {weatherCurrent,type WeatherLayer} from '../data/weather';
import type {WeatherRegionId} from '../data/regions';

const loading:WeatherLoad={phase:'loading',message:'Loading weather…'};
interface WeatherSession {
 gate:WeatherGate;
 state:WeatherLoad;
 lastGood?:Extract<WeatherLoad,{phase:'ready'}>;
}

export function useWeatherLayer(layer:WeatherLayer,enabled:boolean,region:WeatherRegionId='singapore'){
 const [latest,setLatest]=useState<{key:string;state:WeatherLoad}|null>(null);
 const sessions=useRef(new Map<string,WeatherSession>());
 const poller=useRef<ReturnType<typeof createWeatherPolling>|null>(null);
 const key=`${layer}:${region}`;
 useEffect(()=>{
  const rainfall=layer==='changi_rainfall';
  const session=sessions.current.get(key)??{gate:{notBefore:0},state:loading};
  sessions.current.set(key,session);
  const current=createWeatherPolling(weatherUrl,layer,session.gate,next=>{
   const {gate,state:previous}=session;
   if(rainfall&&(next.phase==='error'||(next.phase==='ready'&&!weatherCurrent(next.data,Date.now()/1000)))){
    session.lastGood=undefined;
   }else if(next.phase==='ready'&&(next.data.layer!=='changi_outlook'||next.data.fetched_at!==null))session.lastGood=next;
   const cached=session.lastGood;
   const outlookCache=cached?.data.layer==='changi_outlook'?cached.data:undefined;
   let state=next;
   if(outlookCache&&next.phase==='error')state={...next,cached:outlookCache};
   if(outlookCache&&next.phase==='ready'&&next.data.layer==='changi_outlook'&&next.data.fetched_at===null)
    state={phase:'error',message:next.data.message??'Weather temporarily unavailable.',cached:outlookCache};
   if(next.phase==='loading'&&!(rainfall&&gate.awaitingProvider)){
    const waiting=gate.notBefore>Date.now();
    if(previous.phase==='error'&&(outlookCache||waiting))state=previous;
    else if(cached&&weatherCurrent(cached.data,Date.now()/1000))state=cached;
    else if(waiting&&!gate.awaitingProvider)state={phase:'paused',message:'Waiting for the next scheduled weather check.'};
   }
   session.state=state;
   setLatest({key,state});
  },region);
  poller.current=current;
  return ()=>current.dispose();
 },[key,layer,region]);
 useEffect(()=>{poller.current?.setEnabled(enabled)},[key,enabled]);
 return enabled?(latest?.key===key?latest.state:loading):{phase:'off' as const,message:''};
}
export function useWeatherPreferences(){
 const [preferences,setPreferences]=useState(()=>{
  try{const v=JSON.parse(sessionStorage.getItem('changi-weather')??'{}');return {wind:v?.wind===true,radar:v?.radar===true,opacity:typeof v?.opacity==='number'?Math.max(.1,Math.min(.85,v.opacity)):.6}}catch{return {wind:false,radar:false,opacity:.6}}
 });
 useEffect(()=>{try{sessionStorage.setItem('changi-weather',JSON.stringify(preferences))}catch{/* Storage is optional. */}},[preferences]);
 return [preferences,setPreferences] as const;
}
