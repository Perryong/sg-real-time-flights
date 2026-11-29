// @vitest-environment jsdom
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {createWeatherPolling} from './weatherPolling';
function startWeatherPolling(...args:Parameters<typeof createWeatherPolling>){
 const poller=createWeatherPolling(...args);
 poller.setEnabled(true);
 return poller.dispose;
}
const payload={layer:'wind',state:'fresh',observed_at:1700000000,fetched_at:1700000000,retry_after:60,message:null,stations:[]};
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(1700000000000);vi.spyOn(document,'visibilityState','get').mockReturnValue('visible')});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();vi.useRealTimers()});
it('polls only its requested layer at the cadence and ignores disposed responses',async()=>{
 const fetcher=vi.fn().mockImplementation(async()=>new Response(JSON.stringify(payload)));vi.stubGlobal('fetch',fetcher);
 const seen=vi.fn(),stop=startWeatherPolling('/api/weather','wind',{notBefore:0},seen);
 await vi.advanceTimersByTimeAsync(0);expect(fetcher.mock.calls[0][0]).toBe('/api/weather?layer=wind');expect(seen.mock.calls.at(-1)?.[0].phase).toBe('ready');
 await vi.advanceTimersByTimeAsync(59999);expect(fetcher).toHaveBeenCalledTimes(1);
 await vi.advanceTimersByTimeAsync(1);expect(fetcher).toHaveBeenCalledTimes(2);
 stop();await vi.advanceTimersByTimeAsync(120000);expect(fetcher).toHaveBeenCalledTimes(2);
});
it('retains Retry-After through hidden tabs and toggle remounts',async()=>{
 const fetcher=vi.fn().mockImplementation(async()=>new Response('{}',{status:429,headers:{'Retry-After':'300'}}));vi.stubGlobal('fetch',fetcher);
 const gate={notBefore:0},seen=vi.fn();let stop=startWeatherPolling('/api/weather','wind',gate,seen);
 await vi.advanceTimersByTimeAsync(0);stop();
 stop=startWeatherPolling('/api/weather','wind',gate,seen);await vi.advanceTimersByTimeAsync(299999);expect(fetcher).toHaveBeenCalledTimes(1);
 await vi.advanceTimersByTimeAsync(1);expect(fetcher).toHaveBeenCalledTimes(2);stop();
});
it('pauses hidden requests and resumes without overlap',async()=>{
 const visibility=vi.spyOn(document,'visibilityState','get');visibility.mockReturnValue('hidden');
 const fetcher=vi.fn().mockImplementation(async()=>new Response(JSON.stringify(payload)));vi.stubGlobal('fetch',fetcher);
 const stop=startWeatherPolling('/api/weather','wind',{notBefore:0},vi.fn());await vi.advanceTimersByTimeAsync(120000);expect(fetcher).not.toHaveBeenCalled();
 visibility.mockReturnValue('visible');document.dispatchEvent(new Event('visibilitychange'));await vi.advanceTimersByTimeAsync(0);expect(fetcher).toHaveBeenCalledTimes(1);stop();
});
it('rejects wrong-layer payloads and aborts late results on disposal',async()=>{
 let resolve:(value:Response)=>void=()=>{};
 vi.stubGlobal('fetch',vi.fn(()=>new Promise<Response>(r=>{resolve=r})));const seen=vi.fn();
 const stop=startWeatherPolling('/api/weather','radar',{notBefore:0},seen);stop();resolve(new Response(JSON.stringify(payload)));await vi.advanceTimersByTimeAsync(0);
 expect(seen.mock.calls.some(c=>c[0].phase==='ready')).toBe(false);
});
it('reserves cadence before an in-flight request is toggled off',async()=>{
 const fetcher=vi.fn(()=>new Promise<Response>(()=>{}));vi.stubGlobal('fetch',fetcher);
 const gate={notBefore:0};const stop=startWeatherPolling('/api/weather','wind',gate,vi.fn());stop();
 const stopAgain=startWeatherPolling('/api/weather','wind',gate,vi.fn());
 await vi.advanceTimersByTimeAsync(59999);expect(fetcher).toHaveBeenCalledTimes(1);
 await vi.advanceTimersByTimeAsync(1);expect(fetcher).toHaveBeenCalledTimes(2);stopAgain();
});
it('caps timer sleeps for monthly Retry-After without shortening the gate',()=>{
 vi.stubGlobal('fetch',vi.fn());const spy=vi.spyOn(globalThis,'setTimeout');
 const gate={notBefore:Date.now()+31*86400000};const stop=startWeatherPolling('/api/weather','wind',gate,vi.fn());
 expect(spy.mock.calls.at(-1)?.[1]).toBe(2147483647);expect(gate.notBefore).toBe(Date.now()+31*86400000);stop();
});
it('polls regional model wind once per fifteen minutes',async()=>{
 const data={...payload,layer:'wind_regional',kind:'model',source:'Open-Meteo',height_m:10,coverage_km:500,points:[],retry_after:900};
 const fetcher=vi.fn().mockImplementation(async()=>new Response(JSON.stringify(data)));vi.stubGlobal('fetch',fetcher);
 const stop=startWeatherPolling('/api/weather','wind_regional',{notBefore:0},vi.fn());
 await vi.advanceTimersByTimeAsync(0);expect(fetcher.mock.calls[0][0]).toBe('/api/weather?layer=wind_regional');
 await vi.advanceTimersByTimeAsync(899999);expect(fetcher).toHaveBeenCalledTimes(1);
 await vi.advanceTimersByTimeAsync(1);expect(fetcher).toHaveBeenCalledTimes(2);stop();
});
it('checks a pending Changi outlook after 15 seconds and resumes the usual cadence after success',async()=>{
 const data={...payload,layer:'changi_outlook',source:'Open-Meteo',location:{name:'Changi Airport',lat:1.3644,lon:103.9915},
  current:{humidity_pct:80,pressure_msl_hpa:1005},daily:[],retry_after:900};
 const visibility=vi.spyOn(document,'visibilityState','get');
 const fetcher=vi.fn().mockResolvedValueOnce(Response.json({...data,state:'unavailable',observed_at:null,fetched_at:null,retry_after:15},
  {status:202,headers:{'Retry-After':'15'}})).mockImplementation(async()=>Response.json(data));
 vi.stubGlobal('fetch',fetcher);
 const gate={notBefore:0},seen=vi.fn();
 let stop=startWeatherPolling('/api/weather','changi_outlook',gate,seen);
 await vi.advanceTimersByTimeAsync(0);expect(seen.mock.calls.at(-1)?.[0].phase).toBe('loading');
 stop();
 visibility.mockReturnValue('hidden');
 stop=startWeatherPolling('/api/weather','changi_outlook',gate,seen);
 await vi.advanceTimersByTimeAsync(5000);expect(fetcher).toHaveBeenCalledTimes(1);
 visibility.mockReturnValue('visible');document.dispatchEvent(new Event('visibilitychange'));
 await vi.advanceTimersByTimeAsync(9999);expect(fetcher).toHaveBeenCalledTimes(1);
 await vi.advanceTimersByTimeAsync(1);expect(fetcher).toHaveBeenCalledTimes(2);
 expect(seen.mock.calls.at(-1)?.[0].phase).toBe('ready');
 await vi.advanceTimersByTimeAsync(899999);expect(fetcher).toHaveBeenCalledTimes(2);
 await vi.advanceTimersByTimeAsync(1);expect(fetcher).toHaveBeenCalledTimes(3);
 stop();
});
it('allows a Changi cache recheck after canceling an in-flight first request',async()=>{
 const fetcher=vi.fn((_url:string,{signal}:RequestInit)=>new Promise<Response>((_resolve,reject)=>{
  signal?.addEventListener('abort',()=>reject(signal.reason),{once:true});
 }));
 vi.stubGlobal('fetch',fetcher);
 const gate={notBefore:0},seen=vi.fn();
 const stop=startWeatherPolling('/api/weather','changi_outlook',gate,seen);
 await vi.advanceTimersByTimeAsync(1000);stop();
 expect(fetcher.mock.calls[0][1].signal?.aborted).toBe(true);
 const stopAgain=startWeatherPolling('/api/weather','changi_outlook',gate,seen);
 await vi.advanceTimersByTimeAsync(13999);expect(fetcher).toHaveBeenCalledTimes(1);
 await vi.advanceTimersByTimeAsync(1);expect(fetcher).toHaveBeenCalledTimes(2);
 stopAgain();
});
