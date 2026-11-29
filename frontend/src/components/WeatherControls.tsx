import type {RadarPlayback} from '../hooks/useRadarPlayback';
import {useEffect,useRef,useState} from 'react';
import type {ReactNode} from 'react';
import {Wind,CloudRain,CloudSun,Globe2,MapPin} from 'lucide-react';
import {rainfallReading,weatherCurrent} from '../data/weather';
import {rainViewerCadence,rainViewerRadiusKm,rainViewerUnavailable} from '../data/rainviewer';
import {WIND_SPEED_STOPS} from '../data/windScale';
import type {WeatherLoad} from '../data/weatherPolling';
import {getRegion,malaysiaWindAreas,type MalaysiaWindAreaId,type WeatherRegionId} from '../data/regions';
import {useWeatherLayer} from '../hooks/useWeather';
import type {RainViewerCoverage} from '../hooks/useRainViewer';
import AirportOutlook,{airportOutlookId} from './AirportOutlook';
interface Preferences {wind:boolean;radar:boolean;opacity:number}
interface Props {id?:string;hidden?:boolean;compact?:boolean;replayControls?:ReactNode;playback?:RadarPlayback;preferences:Preferences;onChange:(p:Preferences)=>void;wind:WeatherLoad;nationwideWind?:Record<MalaysiaWindAreaId,WeatherLoad>;onToggleNationwideWind?:()=>void;radar:WeatherLoad;unavailable:string|null;now:number;radarError:boolean;region?:WeatherRegionId;rainViewerCoverage?:RainViewerCoverage}
const timeFormat=(timeZone:string)=>new Intl.DateTimeFormat('en-SG',{timeZone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const localTime={SGT:timeFormat('Asia/Singapore'),MYT:timeFormat('Asia/Kuala_Lumpur')};
type Zone=keyof typeof localTime;
const time=(at:number,zone:Zone)=>localTime[zone].format(new Date(at*1000));
function status(load:WeatherLoad,now:number,zone:Zone,imageError=false,displayedAt:number|null=null){
 if(imageError)return 'Radar image unavailable. Waiting for the next frame.';
 if(load.phase!=='ready')return load.message;
 const data=load.data;
 if(!weatherCurrent(data,now))return data.message??(data.state==='unavailable'?'Weather unavailable.':data.layer==='wind_regional'&&!data.points.length?'No regional wind estimates.':data.layer==='wind'&&!data.stations.length?'No reporting stations.':'Out of date. Overlay hidden.');
 if(data.layer==='radar_wide')return displayedAt===null?'Loading radar image…':
  <time dateTime={new Date(displayedAt*1000).toISOString()}>{time(displayedAt,zone)} {zone}</time>;
 if(data.layer==='wind_regional')return `Model valid ${time(data.observed_at!,zone)} ${zone} · ${data.points.length} model ${data.points.length===1?'point':'points'}`;
 return `${data.layer==='wind'?`${data.stations.length} stations · `:''}${time(data.observed_at!,zone)} ${zone}`;
}
function ChangiRainfall({load,now}:{load:WeatherLoad;now:number}){
 const reading=load.phase==='ready'&&load.data.layer==='changi_rainfall'?rainfallReading(load.data,now):null;
 const message=load.phase==='loading'?'Loading rainfall…':load.phase==='paused'?'Waiting for rainfall update…':'Rainfall unavailable.';
 return <section className="weather-rainfall" aria-label="Changi rain gauge">
  <strong>Changi rain gauge · S24</strong>
  <p aria-live="polite" aria-atomic="true">{reading?<>
   <b>{reading.millimetres} mm in 5 min</b>
   <span>Measured <time dateTime={new Date(reading.observedAt*1000).toISOString()}>{time(reading.observedAt,'SGT')} SGT</time>{reading.delayed&&' · Delayed'}</span>
  </>:message}</p>
 </section>;
}
export default function WeatherControls({id,hidden,compact=false,replayControls,preferences,onChange,wind,nationwideWind,onToggleNationwideWind,radar,unavailable,now,radarError,playback,region='singapore',rainViewerCoverage='checking'}:Props){
 const [opacity,setOpacity]=useState(preferences.opacity);
 const [outlookOpen,setOutlookOpen]=useState(false);
 const [detailsOpen,setDetailsOpen]=useState(true);
 const outlookButton=useRef<HTMLButtonElement>(null);
 const center=getRegion(region);
 const malaysia=region!=='singapore';
 const showScopeButton=malaysia&&onToggleNationwideWind;
 const outlookLabel=malaysia?'Airport outlook':'Changi outlook';
 const zone=malaysia?'MYT':'SGT';
 const showOutlook=outlookOpen&&!unavailable&&!hidden;
 const outlook=useWeatherLayer('changi_outlook',showOutlook,region);
 useEffect(()=>{if(unavailable||hidden)setOutlookOpen(false)},[unavailable,hidden]);
 const dismissOutlook=()=>{
  setOutlookOpen(false);
  outlookButton.current?.focus();
 };
 const radarBlocked=malaysia&&rainViewerCoverage!=='covered';
 const coverageMessage=rainViewerCoverage==='outside'?'Outside radar coverage':rainViewerCoverage==='error'?rainViewerUnavailable:'Checking radar coverage…';
 const showRadar=preferences.radar&&!radarBlocked;
 const enabled=preferences.wind||showRadar;
 const showRainfall=showRadar&&!malaysia&&!unavailable&&!hidden&&detailsOpen&&!playback?.showHistoryBanner;
 const rainfall=useWeatherLayer('changi_rainfall',showRainfall);
 useEffect(()=>{if(!enabled||unavailable)setDetailsOpen(true)},[enabled,unavailable]);
 const at=playback?.displayedAt;
 const liveStatus=malaysia?(at!=null?<>
  <time dateTime={new Date(at*1000).toISOString()}>{time(at,zone)} {zone}</time>
  {now-at>rainViewerCadence*2&&' · Updates delayed'}
 </>:playback?.liveStatus):status(radar,now,zone,radarError,at);
 const toggle=(layer:'wind'|'radar')=>onChange({...preferences,[layer]:!preferences[layer]});
 const commit=()=>onChange({...preferences,opacity});
 return <section id={id} className="weather-controls panel" aria-label="Weather layers" hidden={hidden}>
  <div className={showScopeButton?"weather-buttons weather-buttons-malaysia":"weather-buttons"}>
   <button aria-pressed={preferences.wind} disabled={!!unavailable} onClick={()=>toggle('wind')}><Wind size={15}/><span>Wind</span></button>
   {showScopeButton&&<button type="button" disabled={!!unavailable} onClick={onToggleNationwideWind}>
    {nationwideWind?<MapPin size={15}/>:<Globe2 size={15}/>}
    <span>{nationwideWind?'Airport wind':'Nationwide wind'}</span>
   </button>}
   <button aria-pressed={showRadar} disabled={!!unavailable||radarBlocked} onClick={()=>toggle('radar')}><CloudRain size={15}/><span>Rain radar</span></button>
   <button ref={outlookButton} aria-haspopup="dialog" aria-expanded={showOutlook} aria-controls={showOutlook?airportOutlookId:undefined} disabled={!!unavailable} onClick={()=>showOutlook?dismissOutlook():setOutlookOpen(true)}><CloudSun size={15}/><span>{outlookLabel}</span></button>
  </div>
  <div className="weather-panel-content">
   {showOutlook&&<AirportOutlook load={outlook} now={now} modal={compact} title={center.airport?.name??'Changi Airport, Singapore'} buttonLabel={outlookLabel} zone={zone} onDismiss={dismissOutlook}/>}
   {!unavailable&&radarBlocked&&<p className="weather-note" role="status">{coverageMessage}</p>}
   {unavailable?<p className="weather-note">{unavailable}</p>:enabled&&<details className="weather-details" open={detailsOpen} onToggle={event=>setDetailsOpen(event.currentTarget.open)}>
    <summary>Weather details</summary>
    {preferences.wind&&<div className="weather-legend">
     <strong>Regional surface wind · 10 m</strong>
     {nationwideWind?malaysiaWindAreas.map(area=><div key={area.id} className="weather-field-status">
      <b>{area.name}</b>
      <p role="status">{status(nationwideWind[area.id],now,zone)}</p>
     </div>):<p role="status">{status(wind,now,zone)}</p>}
     <div className="wind-scale" style={{background:`linear-gradient(90deg, ${WIND_SPEED_STOPS.map(({speed,color})=>`${color} ${speed*10}%`).join(', ')})`}}/>
     <div className="wind-scale-key">
      <ol className="wind-scale-labels" role="list" aria-label="Wind speed in metres per second">
       {WIND_SPEED_STOPS.map(({speed},index)=><li key={speed} style={{left:`${speed*10}%`}}>{speed}{index===WIND_SPEED_STOPS.length-1?'+':''}</li>)}
      </ol>
      <span aria-hidden="true">m/s</span>
     </div>
     <small>{nationwideWind?'Model grid.':`Model grid · ${center.radius} km region.`} Trails and arrowheads point downwind.</small>
     {playback?.showHistoryBanner&&<p>Wind uses the latest model time during radar playback.</p>}
     <a className="weather-credit" href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo · CC BY 4.0</a>
    </div>}
    {showRadar&&<div className="weather-legend">
     <strong>Rain radar · {malaysia?rainViewerRadiusKm:480} km</strong>
     {!playback?.showHistoryBanner&&<p role="status">{liveStatus}</p>}
     {showRainfall&&<ChangiRainfall load={rainfall} now={now}/>}
     {playback&&!playback.showHistoryBanner&&<button className="radar-history-open" onClick={playback.enter}>Past hour</button>}
     <div className={malaysia?'rain-scale rainviewer-scale':'rain-scale'}/><div className="rain-labels"><span>Light</span><span>Heavy</span></div>
     <label className="weather-opacity">Opacity <output>{Math.round(opacity*100)}%</output><input aria-label="Radar opacity" type="range" min="10" max="85" step="5" value={opacity*100} onChange={e=>setOpacity(Number(e.target.value)/100)} onPointerUp={commit} onKeyUp={commit} onBlur={commit}/></label>
    </div>}
    {showRadar&&!malaysia&&<a className="weather-credit" href="https://data.gov.sg/datasets/d_418e9ac3414fd927b7405631e0a7bc82/view" target="_blank" rel="noreferrer">MSS / NEA via data.gov.sg</a>}
   </details>}
   {replayControls}
  </div>
 </section>;
}
