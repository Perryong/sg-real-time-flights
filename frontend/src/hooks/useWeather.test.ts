// @vitest-environment jsdom
import {act,cleanup,renderHook} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {useWeatherLayer} from './useWeather';
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.unstubAllGlobals();vi.useRealTimers()});
it('retains the known request-limit error when re-enabled during the regional retry delay',async()=>{
 vi.useFakeTimers();vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');
 const fetcher=vi.fn(async()=>new Response('{}',{status:429,headers:{'Retry-After':'900'}}));vi.stubGlobal('fetch',fetcher);
 const hook=renderHook(({enabled})=>useWeatherLayer('wind_regional',enabled),{initialProps:{enabled:true}});
 await act(()=>vi.advanceTimersByTimeAsync(0));expect(hook.result.current.phase).toBe('error');
 hook.rerender({enabled:false});expect(hook.result.current.phase).toBe('off');
 hook.rerender({enabled:true});await act(()=>vi.advanceTimersByTimeAsync(0));
 expect(hook.result.current.phase).toBe('error');expect(fetcher).toHaveBeenCalledTimes(1);
});
it('shows a waiting state rather than loading when an interrupted request is gated',async()=>{
 vi.useFakeTimers();vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');
 vi.stubGlobal('fetch',vi.fn(()=>new Promise<Response>(()=>{})));
 const hook=renderHook(({enabled})=>useWeatherLayer('wind_regional',enabled),{initialProps:{enabled:true}});
 hook.rerender({enabled:false});hook.rerender({enabled:true});
 expect(hook.result.current).toEqual({phase:'paused',message:'Waiting for the next scheduled weather check.'});
});
it('keeps a truthful waiting state after a hidden tab resumes inside a retry delay',async()=>{
 vi.useFakeTimers();const visibility=vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');
 const fetcher=vi.fn(async()=>new Response('{}',{status:429,headers:{'Retry-After':'900'}}));vi.stubGlobal('fetch',fetcher);
 const hook=renderHook(()=>useWeatherLayer('wind_regional',true));await act(()=>vi.advanceTimersByTimeAsync(0));
 act(()=>{visibility.mockReturnValue('hidden');document.dispatchEvent(new Event('visibilitychange'))});
 act(()=>{visibility.mockReturnValue('visible');document.dispatchEvent(new Event('visibilitychange'))});
 expect(hook.result.current.phase).toBe('paused');expect(fetcher).toHaveBeenCalledTimes(1);
});
it('retains dated Changi data on refresh failure and stops checks while closed',async()=>{
 vi.useFakeTimers();vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');
 const now=Date.now()/1000;
 const payload={layer:'changi_outlook',state:'fresh',observed_at:now,fetched_at:now,retry_after:900,message:null,source:'Open-Meteo',
  location:{name:'Changi Airport',lat:1.3644,lon:103.9915},current:{humidity_pct:0,pressure_msl_hpa:1005},daily:[]};
 const fetcher=vi.fn().mockResolvedValueOnce(Response.json(payload)).mockResolvedValueOnce(new Response('{}',{status:503}));
 vi.stubGlobal('fetch',fetcher);
 const hook=renderHook(({enabled})=>useWeatherLayer('changi_outlook',enabled),{initialProps:{enabled:true}});
 await act(()=>vi.advanceTimersByTimeAsync(0));expect(hook.result.current).toMatchObject({phase:'ready',data:payload});
 await act(()=>vi.advanceTimersByTimeAsync(900000));expect(hook.result.current).toMatchObject({phase:'error',cached:payload});
 hook.rerender({enabled:false});
 await act(()=>vi.advanceTimersByTimeAsync(1800000));
 expect(hook.result.current.phase).toBe('off');expect(fetcher).toHaveBeenCalledTimes(2);
});
it('checks the selected airport immediately without carrying over Changi outlook',async()=>{
 vi.useFakeTimers();vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');
 const now=Date.now()/1000;
 const changi={layer:'changi_outlook',state:'fresh',observed_at:now,fetched_at:now,retry_after:900,message:null,source:'Open-Meteo',
  location:{name:'Changi Airport',lat:1.3644,lon:103.9915},current:{humidity_pct:75,pressure_msl_hpa:1005},daily:[]};
 const fetcher=vi.fn().mockResolvedValueOnce(Response.json(changi)).mockResolvedValueOnce(new Response('{}',{status:503}));
 vi.stubGlobal('fetch',fetcher);
 const hook=renderHook(({region})=>useWeatherLayer('changi_outlook',true,region),{initialProps:{region:'singapore' as 'singapore'|'my-wmkk'}});
 await act(()=>vi.advanceTimersByTimeAsync(0));expect(hook.result.current).toMatchObject({phase:'ready',data:changi});
 hook.rerender({region:'my-wmkk'});
 expect(hook.result.current.phase).toBe('loading');
 await act(()=>vi.advanceTimersByTimeAsync(0));
 expect(fetcher.mock.calls[1][0]).toBe('/api/weather?layer=changi_outlook&region=my-wmkk');
 expect(hook.result.current).toEqual({phase:'error',message:'Weather temporarily unavailable.'});
});
it.each(['my-east','my-wbgz'] as const)('retains Retry-After for %s wind received while closed and stops subsequent checks on exit',async region=>{
 vi.useFakeTimers();vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');
 let resolveFirst!:(response:Response)=>void;
 const first=new Promise<Response>(resolve=>{resolveFirst=resolve});
 const fetcher=vi.fn().mockReturnValueOnce(first).mockResolvedValue(new Response(null,{status:503}));
 vi.stubGlobal('fetch',fetcher);
 const hook=renderHook(({enabled})=>useWeatherLayer('wind_regional',enabled,region),{initialProps:{enabled:true}});
 hook.rerender({enabled:false});
 await act(async()=>resolveFirst(new Response(null,{status:429,headers:{'Retry-After':'1800'}})));
 expect(hook.result.current.phase).toBe('off');
 hook.rerender({enabled:true});
 expect(hook.result.current).toEqual({phase:'error',message:'Weather request limit reached. Retrying later.'});
 await act(()=>vi.advanceTimersByTimeAsync(1_799_999));
 expect(fetcher).toHaveBeenCalledTimes(1);
 await act(()=>vi.advanceTimersByTimeAsync(1));
 expect(fetcher).toHaveBeenCalledTimes(2);
 hook.rerender({enabled:false});
 await act(()=>vi.advanceTimersByTimeAsync(1_800_000));
 expect(fetcher).toHaveBeenCalledTimes(2);
});
it('aborts a pending nationwide request when the tab goes hidden after leaving the view',async()=>{
 vi.useFakeTimers();const visibility=vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');
 const fetcher=vi.fn((_url:string,{signal}:RequestInit)=>new Promise<Response>((_resolve,reject)=>{
  signal?.addEventListener('abort',()=>reject(signal.reason),{once:true});
 }));
 vi.stubGlobal('fetch',fetcher);
 const hook=renderHook(({enabled})=>useWeatherLayer('wind_regional',enabled,'my-peninsular'),{initialProps:{enabled:true}});
 const signal=fetcher.mock.calls[0][1].signal;
 hook.rerender({enabled:false});expect(signal?.aborted).toBe(false);
 await act(async()=>{visibility.mockReturnValue('hidden');document.dispatchEvent(new Event('visibilitychange'))});
 expect(signal?.aborted).toBe(true);
 act(()=>{visibility.mockReturnValue('visible');document.dispatchEvent(new Event('visibilitychange'))});
 await act(()=>vi.advanceTimersByTimeAsync(1_800_000));
 expect(fetcher).toHaveBeenCalledTimes(1);
});
