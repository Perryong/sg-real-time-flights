// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,within} from '@testing-library/react';
import WeatherControls from './WeatherControls';
import type {RegionalWindWeather} from '../data/weather';
import {useRadarPlayback} from '../hooks/useRadarPlayback';
afterEach(cleanup);
const now=1800000000;
const data:RegionalWindWeather={layer:'wind_regional',state:'fresh',observed_at:now-900,fetched_at:now,retry_after:900,message:null,kind:'model',source:'Open-Meteo',height_m:10,coverage_km:500,points:[{id:'grid-1',lat:3,lon:103,speed_mps:4,from_deg:30}]};
const props={preferences:{wind:true,radar:true,opacity:.6},onChange:vi.fn(),wind:{phase:'ready' as const,data},radar:{phase:'error' as const,message:'Weather request limit reached. Retrying later.'},unavailable:null,now,radarError:false};
it('distinguishes model valid time from station observations and labels real radar range',()=>{
 render(<WeatherControls {...props}/>);
 expect(screen.getByText('Regional surface wind · 10 m')).toBeTruthy();
 expect(screen.getByText(/Trails and arrowheads point downwind/)).toBeTruthy();
 expect(screen.getByText(/^Model valid .* SGT · 1 model point$/)).toBeTruthy();
 const scale=screen.getByRole('list',{name:'Wind speed in metres per second'});
 expect(scale.textContent).toBe('02510+');
 expect(screen.getByRole('button',{name:'Changi outlook'}).getAttribute('aria-expanded')).toBe('false');
 expect(screen.getByText('Rain radar · 480 km')).toBeTruthy();
 expect(screen.queryByText(/reporting stations/)).toBeNull();
 expect(screen.getByText(/Weather request limit reached/)).toBeTruthy();
});

it('disables Changi outlook along with weather outside an eligible view',()=>{
 render(<WeatherControls {...props} unavailable="Weather is unavailable in Tokyo."/>);
 expect(screen.getByRole('button',{name:'Changi outlook'}).hasAttribute('disabled')).toBe(true);
 expect(screen.getByText('Weather is unavailable in Tokyo.')).toBeTruthy();
});
it('does not present expired or missing model points as current wind',()=>{
 const view=render(<WeatherControls {...props} now={now+901}/>);
 expect(screen.getByText('Out of date. Overlay hidden.')).toBeTruthy();
 view.rerender(<WeatherControls {...props} wind={{phase:'ready',data:{...data,points:[]}}}/>);
 expect(screen.getByText('No regional wind estimates.')).toBeTruthy();
});

it('disables the radar at a Malaysian airport outside the coverage mask',()=>{
 render(<WeatherControls {...props} region="my-wbga" rainViewerCoverage="outside"/>);
 expect(screen.getByRole('button',{name:'Rain radar'})).toHaveProperty('disabled',true);
 expect(screen.getByRole('button',{name:'Rain radar'}).getAttribute('aria-pressed')).toBe('false');
 expect(screen.getByText('Outside radar coverage',{exact:true})).toBeTruthy();
 expect(screen.queryByRole('button',{name:'Past hour'})).toBeNull();
});

it('shows the installed Singapore radar time while a newer image is pending',()=>{
 const live={url:'https://example.test/rain.png',west:99.638609,south:-2.967382,east:108.290871,north:5.657912,observed_at:now-300,expires_at:now+1800};
 function LiveRadar({frame}:{frame:typeof live}){
  const playback=useRadarPlayback(true,frame,now);
  const radar={phase:'ready' as const,data:{layer:'radar_wide' as const,range_km:480 as const,state:'fresh' as const,observed_at:frame.observed_at,fetched_at:now,retry_after:300,message:null,radar:frame}};
  return <><WeatherControls {...props} radar={radar} playback={playback}/>
   <button onClick={()=>playback.onReady(frame.observed_at)}>Install image</button></>;
 }
 const view=render(<LiveRadar frame={live}/>);
 expect(screen.getByText('Loading radar image…')).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Install image'}));
 expect(screen.getByText('15:55 SGT').getAttribute('datetime')).toBe(new Date(live.observed_at*1000).toISOString());
 view.rerender(<LiveRadar frame={{...live,url:live.url+'?new',observed_at:now}}/>);
 expect(screen.getByText('15:55 SGT')).toBeTruthy();
 expect(screen.queryByText('16:00 SGT')).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Install image'}));
 expect(screen.getByText('16:00 SGT')).toBeTruthy();
});

it('adds a delay notice beside the displayed Malaysia composite time when updates are old',()=>{
 const observedAt=now-1800;
 function LiveRadar(){
  const playback=useRadarPlayback(true,null,now,'my-wmkj',{phase:'ready',revision:{},frames:[{
   source:'rainviewer',region:'my-wmkj',centerLat:1.64,west:101,south:0,east:106,north:4,
   url:'https://tilecache.rainviewer.com/sample.png',observed_at:observedAt,expires_at:now+1800,
  }]});
  return <><WeatherControls {...props} playback={playback} region="my-wmkj" rainViewerCoverage="covered"/>
   <button onClick={()=>playback.onReady(observedAt)}>Install image</button></>;
 }
 render(<LiveRadar/>);
 expect(screen.queryByText(/Updates delayed/)).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Install image'}));
 expect(screen.getByText('15:30 MYT').closest('p')?.textContent).toBe('15:30 MYT · Updates delayed');
});

it('offers nationwide wind even when local wind is off and only in Malaysia',()=>{
 const onToggle=vi.fn();
 const view=render(<WeatherControls {...props} preferences={{...props.preferences,wind:false}} region="my-wmkk" onToggleNationwideWind={onToggle}/>);
 fireEvent.click(screen.getByRole('button',{name:'Nationwide wind'}));
 expect(onToggle).toHaveBeenCalledOnce();
 expect(screen.getByRole('button',{name:'Wind'}).getAttribute('aria-pressed')).toBe('false');
 view.rerender(<WeatherControls {...props} onToggleNationwideWind={onToggle}/>);
 expect(screen.queryByRole('button',{name:'Nationwide wind'})).toBeNull();
});

it('shows separate model status for each nationwide field and offers a return to airport wind',()=>{
 const onToggle=vi.fn();
 const nationwideWind={
  'my-peninsular':{phase:'ready' as const,data:{...data,region:'my-peninsular' as const}},
  'my-east':{phase:'loading' as const,message:'Loading weather…'},
 };
 const view=render(<WeatherControls {...props} region="my-wmkk" nationwideWind={nationwideWind} onToggleNationwideWind={onToggle}/>);
 const peninsular=screen.getByText('Peninsular Malaysia').parentElement!;
 const east=screen.getByText('East Malaysia').parentElement!;
 expect(within(peninsular).getByRole('status').textContent).toMatch(/^Model valid .* MYT/);
 expect(within(east).getByRole('status').textContent).toBe('Loading weather…');
 view.rerender(<WeatherControls {...props} region="my-wmkk" nationwideWind={{
  ...nationwideWind,'my-east':{phase:'ready',data:{...data,state:'stale',region:'my-east'}},
 }} onToggleNationwideWind={onToggle}/>);
 expect(within(peninsular).getByRole('status').textContent).toMatch(/^Model valid .* MYT/);
 expect(within(east).getByRole('status').textContent).toBe('Out of date. Overlay hidden.');
 fireEvent.click(screen.getByRole('button',{name:'Airport wind'}));
 expect(onToggle).toHaveBeenCalledOnce();
});
