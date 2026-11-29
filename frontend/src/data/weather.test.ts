import {expect,it} from 'vitest';
import {localForecastDates,outlookFreshness,parseWeather,rainfallReading,weatherCurrent,type ChangiRainfallWeather} from './weather';
const now=1800000000;
const wind={layer:'wind',state:'fresh',observed_at:now-60,fetched_at:now,retry_after:60,message:null,stations:[{id:'S1',name:'Changi',lat:1.36,lon:103.99,speed_mps:2,from_deg:90}]};
const radar={layer:'radar',state:'fresh',observed_at:now-300,fetched_at:now,retry_after:300,message:null,radar:{url:'https://dgs-backend-app-assets-production.s3.ap-southeast-1.amazonaws.com/test.png',west:103.34,south:.72,east:104.6,north:1.98,observed_at:now-300,expires_at:now+600}};
it('accepts independently typed wind and radar observations',()=>{
 expect(parseWeather(wind,'wind')).toEqual(wind);expect(parseWeather(radar,'radar')).toEqual(radar);
 expect(parseWeather(wind,'radar')).toBeNull();
});
it('rejects invalid observations instead of manufacturing calm or clear weather',()=>{
 for(const bad of [null,{...wind,stations:[{...wind.stations[0],speed_mps:null}]},{...wind,stations:[{...wind.stations[0],from_deg:361}]},{...wind,observed_at:'today'}])expect(parseWeather(bad,'wind')).toBeNull();
 expect(parseWeather({...radar,radar:{...radar.radar,url:'http://example.org/a.png'}},'radar')).toBeNull();
 expect(parseWeather({...radar,radar:{...radar.radar,east:102}},'radar')).toBeNull();
});
it('does not show stale, future or expired weather as current',()=>{
 const w=parseWeather(wind,'wind')!,r=parseWeather(radar,'radar')!;
 expect(weatherCurrent(w,now)).toBe(true);expect(weatherCurrent(w,now+601)).toBe(false);
 expect(weatherCurrent(r,now+601)).toBe(false);expect(weatherCurrent(w,now-200)).toBe(false);
 expect(weatherCurrent({...w,state:'stale'},now)).toBe(false);
});
const regional={layer:'wind_regional',kind:'model',source:'Open-Meteo',height_m:10,coverage_km:500,state:'fresh',observed_at:now-900,fetched_at:now,retry_after:900,message:null,points:[{id:'grid-1',lat:3,lon:103,speed_mps:4,from_deg:180}]};
const wide={...radar,layer:'radar_wide',range_km:480,radar:{...radar.radar,west:99.638609,east:108.290871,south:-2.967382,north:5.657912}};
it('accepts explicitly modelled regional wind and keeps stations distinct',()=>{
 expect(parseWeather(regional,'wind_regional')).toEqual(regional);
 for(const bad of [{...regional,kind:'observed'},{...regional,height_m:1000},{...regional,coverage_km:700},{...regional,points:undefined,stations:wind.stations},{...regional,points:[{...regional.points[0],speed_mps:null}]},{...regional,points:[{...regional.points[0],lat:20}]},{...regional,points:[regional.points[0],regional.points[0]]}])expect(parseWeather(bad,'wind_regional')).toBeNull();
 expect(parseWeather(regional,'wind')).toBeNull();
});
it('accepts only wind for the nationwide scopes and validates each geographic circle',()=>{
 const peninsular={...regional,region:'my-peninsular',coverage_km:620,points:[{...regional.points[0],lat:4,lon:101.75}]};
 const east={...regional,region:'my-east',coverage_km:780,points:[{...regional.points[0],lat:4.15,lon:114.5}]};
 expect(parseWeather(peninsular,'wind_regional','my-peninsular')).toEqual(peninsular);
 expect(parseWeather(east,'wind_regional','my-east')).toEqual(east);
 expect(parseWeather(east,'wind_regional','my-peninsular')).toBeNull();
 expect(parseWeather({...east,points:peninsular.points},'wind_regional','my-east')).toBeNull();
 expect(parseWeather({...wind,region:'my-east'},'wind','my-east')).toBeNull();
});
it('accepts 480 km bounds but rejects a relabelled 70 km image',()=>{
 expect(parseWeather(wide,'radar_wide')).toEqual(wide);
 expect(parseWeather({...wide,range_km:70},'radar_wide')).toBeNull();
 expect(parseWeather({...wide,radar:radar.radar},'radar_wide')).toBeNull();
 expect(parseWeather({...wide,radar:{...wide.radar,observed_at:now}},'radar_wide')).toBeNull();
});
it('uses model valid time with a 30 minute freshness limit and requires usable points',()=>{
 const model=parseWeather(regional,'wind_regional');expect(model).not.toBeNull();
 if(!model)throw Error('Expected regional weather');
 expect(weatherCurrent(model,now)).toBe(true);expect(weatherCurrent(model,now+901)).toBe(false);
 expect(weatherCurrent({...model,observed_at:now+31},now)).toBe(false);
 const empty=parseWeather({...regional,points:[]},'wind_regional');expect(empty&&weatherCurrent(empty,now)).toBe(false);
});
const history={layer:'radar_history',range_km:480,window_start:now-3600,window_end:now,expected_frames:13,state:'fresh',observed_at:now-300,fetched_at:now,retry_after:300,message:null,frames:[{...wide.radar,observed_at:now-3600},{...wide.radar,url:wide.radar.url+'?frame=2',observed_at:now-300}]};
it('accepts historical frames older than the live freshness limit without filling gaps',()=>{
 const parsed=parseWeather(history,'radar_history');expect(parsed).toEqual(history);
 expect(parsed&&weatherCurrent(parsed,now)).toBe(true);
 expect(parsed&&weatherCurrent(parsed,now+901)).toBe(false);
});
it('rejects duplicate, unordered, out-of-window and relabelled history images',()=>{
 for(const bad of [{...history,frames:[history.frames[1],history.frames[0]]},{...history,frames:[history.frames[0],history.frames[0]]},{...history,frames:[{...history.frames[0],observed_at:now-3900}]},{...history,frames:[radar.radar]},{...history,window_start:now-7200},{...history,expected_frames:25}])expect(parseWeather(bad,'radar_history')).toBeNull();
});
it('does not expose expired history or unavailable snapshots as playable',()=>{
 const expired=parseWeather({...history,frames:history.frames.map(f=>({...f,expires_at:now-1}))},'radar_history');
 expect(expired&&weatherCurrent(expired,now)).toBe(false);
 const unavailable=parseWeather({...history,state:'unavailable'},'radar_history');expect(unavailable&&weatherCurrent(unavailable,now)).toBe(false);
});

const outlook={
 layer:'changi_outlook',state:'fresh',observed_at:now-900,fetched_at:now-100,retry_after:900,message:null,
 source:'Open-Meteo',location:{name:'Changi Airport',lat:1.3644,lon:103.9915},
 current:{humidity_pct:0,pressure_msl_hpa:null},
 daily:[
  {date:'2026-11-30',weather_code:0,low_c:24,high_c:null},
  {date:'2026-12-01',weather_code:999,low_c:30,high_c:23},
  {date:'2026-12-02',weather_code:97,low_c:null,high_c:34},
  {date:'2026-02-30',weather_code:2,low_c:24,high_c:31},
 ],
};
it('preserves outlook fields independently and validates the fixed airport and dates',()=>{
 expect(parseWeather(outlook,'changi_outlook')).toMatchObject({
  current:{humidity_pct:0,pressure_msl_hpa:null},
  daily:[
   {date:'2026-11-30',weather_code:0,low_c:24,high_c:null},
   {date:'2026-12-01',weather_code:null,low_c:null,high_c:null},
   {date:'2026-12-02',weather_code:97,low_c:null,high_c:34},
  ],
 });
 expect(parseWeather({...outlook,location:{...outlook.location,lon:103}},'changi_outlook')).toBeNull();
});
it('advances tomorrow and the four following dates at Singapore midnight',()=>{
 expect(localForecastDates(Date.parse('2026-11-30T15:59:59Z')/1000)).toEqual(['2026-12-01','2026-12-02','2026-12-03','2026-12-04','2026-12-05']);
 expect(localForecastDates(Date.parse('2026-11-30T16:00:00Z')/1000)).toEqual(['2026-12-02','2026-12-03','2026-12-04','2026-12-05','2026-12-06']);
});
it('ages current model time and the forecast retrieval independently',()=>{
 const data=parseWeather(outlook,'changi_outlook');
 if(data?.layer!=='changi_outlook')throw Error('Expected Changi outlook');
 expect(outlookFreshness(data,now+901)).toEqual({current:'stale',forecast:'fresh'});
 expect(outlookFreshness(data,now+2701)).toEqual({current:'unavailable',forecast:'fresh'});
 expect(outlookFreshness(data,now+3501)).toEqual({current:'unavailable',forecast:'stale'});
 expect(outlookFreshness(data,now+21501)).toEqual({current:'unavailable',forecast:'unavailable'});
});

const rainfall:ChangiRainfallWeather={layer:'changi_rainfall',state:'fresh',observed_at:now,fetched_at:now,retry_after:300,message:null,rainfall_mm:0};
it('parses measured zero and absence, and rejects invalid amounts, timestamps and regions',()=>{
 expect(parseWeather(rainfall,'changi_rainfall')).toEqual(rainfall);
 const missing={...rainfall,state:'unavailable',observed_at:null,rainfall_mm:null};
 expect(parseWeather(missing,'changi_rainfall')).toEqual(missing);
 for(const invalid of [-1,Infinity,NaN,'0',undefined]){
  expect(parseWeather({...rainfall,rainfall_mm:invalid},'changi_rainfall')).toBeNull();
 }
 for(const invalid of [null,8.64e12+1]){
  expect(parseWeather({...rainfall,observed_at:invalid},'changi_rainfall')).toBeNull();
 }
 expect(parseWeather({...rainfall,region:'my-wmkk'},'changi_rainfall','my-wmkk')).toBeNull();
});
it('classifies gauge age by the observation time through the fresh and delayed limits',()=>{
 const reading={millimetres:0,observedAt:now,delayed:false};
 expect(rainfallReading(rainfall,now-31)).toBeNull();
 expect(rainfallReading(rainfall,now-30)).toEqual(reading);
 expect(rainfallReading(rainfall,now+600)).toEqual(reading);
 expect(rainfallReading(rainfall,now+601)).toEqual({...reading,delayed:true});
 expect(rainfallReading(rainfall,now+1800)).toEqual({...reading,delayed:true});
 expect(rainfallReading(rainfall,now+1801)).toBeNull();
 expect(rainfallReading({...rainfall,state:'stale'},now)).toEqual({...reading,delayed:true});
 expect(rainfallReading({...rainfall,state:'unavailable'},now)).toBeNull();
});
