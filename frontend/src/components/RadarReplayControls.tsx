import type {RadarPlayback} from '../hooks/useRadarPlayback';
const dateFormat=(timeZone:string)=>new Intl.DateTimeFormat('en-SG',{timeZone,day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const radarFormats={SGT:dateFormat('Asia/Singapore'),MYT:dateFormat('Asia/Kuala_Lumpur')};
export const radarTime=(at:number,zone:keyof typeof radarFormats='SGT')=>`${radarFormats[zone].format(new Date(at*1000))} ${zone}`;
export default function RadarReplayControls({playback:p,windValidAt}:{playback:RadarPlayback;windValidAt:number|null}){
 if(!p.showHistoryBanner)return null;
 const time=(at:number)=>radarTime(at,p.source==='rainviewer'?'MYT':'SGT');
 const first=p.frames[0],last=p.frames.at(-1),selected=p.frames[p.index];
 return <section className="radar-history-banner panel" aria-label="Rain radar playback">
  <div className="radar-replay-heading"><strong>HISTORICAL RAIN</strong><span>Aircraft remain live</span></div>
  <div className="radar-replay-time" role="status">{p.displayedAt===null?'No radar image displayed':`Shown ${time(p.displayedAt)}`}</div>
  {windValidAt!==null&&<p className="radar-replay-wind">Wind model valid <time dateTime={new Date(windValidAt*1000).toISOString()}>{time(windValidAt)}</time></p>}
  <div className="radar-replay-actions">
   <button disabled={!p.playing&&(p.mode!=='history'||p.frames.length<2||!p.loaded||p.imageError)} onClick={p.togglePlay}>{p.playing?'Pause radar':'Play radar'}</button>
   <button onClick={p.returnLive}>Return to Live</button>
  </div>
  <input aria-label="Rain radar time" aria-valuetext={selected?time(selected.observed_at):'No frames available'} type="range" min="0" max={Math.max(0,p.frames.length-1)} step="1" value={p.index} disabled={p.mode!=='history'||p.frames.length<2} onChange={e=>p.seek(Number(e.target.value))}/>
  {first&&last&&<div className="radar-replay-range"><span>{time(first.observed_at)}</span><span>{time(last.observed_at)}</span></div>}
  <p className="radar-replay-status">{p.historyStatus}</p>
 </section>;
}
