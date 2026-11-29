import {malaysiaRegion,type MalaysiaAirport,type MalaysiaRegionId} from './regions';
import type {RadarFrame} from './weather';

const manifestUrl='https://api.rainviewer.com/public/weather-maps.json';
const tileHost='https://tilecache.rainviewer.com';
const tileSize=512, radarZoom=6, coverageZoom=7;
const radians=Math.PI/180;
const radarPixels=tileSize*2**radarZoom;
const mercatorY=(lat:number)=>(1-Math.asinh(Math.tan(lat*radians))/Math.PI)/2;
export const rainViewerRadiusKm=200;
export const rainViewerCadence=600;
export const rainViewerUnavailable='Radar temporarily unavailable.';
export const rainViewerCreditUrl='https://www.rainviewer.com/';

interface ManifestFrame {time:number;path:string}
export interface RainViewerFrame extends RadarFrame {
 source:'rainviewer';region:MalaysiaRegionId;centerLat:number;
}
export type RadarMapFrame=RadarFrame|RainViewerFrame;

const record=(value:unknown):value is Record<string,unknown>=>typeof value==='object'&&value!==null;
export function parseRainViewerManifest(value:unknown):ManifestFrame[]|null {
 if(!record(value)||value.host!==tileHost||!record(value.radar)||!Array.isArray(value.radar.past)||value.radar.past.length>24)return null;
 const frames=new Map<number,ManifestFrame>();
 for(const frame of value.radar.past){
  if(!record(frame))continue;
  const {time,path}=frame;
  if(typeof time!=='number'||!Number.isSafeInteger(time)||time<=0||time>8.64e12||frames.has(time))continue;
  if(typeof path!=='string'||!/^\/v2\/radar\/[A-Za-z0-9]{1,64}$/.test(path))continue;
  frames.set(time,{time,path});
 }
 return [...frames.values()].sort((a,b)=>a.time-b.time);
}

export function rainViewerFrames(manifest:readonly ManifestFrame[],airport:MalaysiaAirport,now:number):RainViewerFrame[] {
 const lat=airport.lat.toFixed(6),lon=airport.lon.toFixed(6);
 const radiusLat=rainViewerRadiusKm/(6371.0088*radians);
 const radiusLon=radiusLat/Math.cos(Number(lat)*radians);
 return manifest.filter(({time})=>time>=now-3600&&time<=now).map(({time,path})=>({
  source:'rainviewer',region:malaysiaRegion(airport),centerLat:Number(lat),observed_at:time,expires_at:time+3600,
  url:`${tileHost}${path}/${tileSize}/${radarZoom}/${lat}/${lon}/2/1_0.png`,
  west:Number(lon)-radiusLon,east:Number(lon)+radiusLon,south:Number(lat)-radiusLat,north:Number(lat)+radiusLat,
 }));
}

export function rainViewerCoverageSample({lat,lon}:MalaysiaAirport){
 const pixels=tileSize*2**coverageZoom;
 const x=Math.floor((lon+180)/360*pixels),y=Math.floor(mercatorY(lat)*pixels);
 return {url:`${tileHost}/v2/coverage/0/${tileSize}/${coverageZoom}/${Math.floor(x/tileSize)}/${Math.floor(y/tileSize)}/0/0_0.png`,x:x%tileSize,y:y%tileSize};
}

export function rainViewerImageCrop(frame:RainViewerFrame){
 const width=(frame.east-frame.west)/360*radarPixels;
 return {left:(tileSize-width)/2,width};
}
export function rainViewerImageRow(frame:RainViewerFrame,latitude:number){
 return tileSize/2+(mercatorY(latitude)-mercatorY(frame.centerLat))*radarPixels;
}

type Cached<T>={value:Promise<T>;until:number};
function cachedRequest<T>(cache:Map<string,Cached<T>>,key:string,maxAge:number,load:()=>Promise<T>){
 const cached=cache.get(key);
 if(cached&&cached.until>Date.now())return cached.value;
 const entry:Cached<T>={value:load().catch(error=>{if(cache.get(key)===entry)cache.delete(key);throw error;}),until:Date.now()+maxAge};
 cache.set(key,entry);
 return entry.value;
}

function rainViewerFetch(url:string,signal?:AbortSignal){
 const timeout=AbortSignal.timeout(15000);
 return fetch(url,{credentials:'omit',redirect:'error',signal:signal?AbortSignal.any([signal,timeout]):timeout});
}

export async function loadRainViewerImage(url:string,signal?:AbortSignal):Promise<ImageBitmap|null> {
 const response=await rainViewerFetch(url,signal);
 if(response.status===404||response.status===410)return null;
 if(!response.ok||response.headers.get('content-type')?.split(';')[0]!=='image/png')throw Error(rainViewerUnavailable);
 const image=await createImageBitmap(await response.blob());
 if(image.width===tileSize&&image.height===tileSize)return image;
 image.close();
 throw Error(rainViewerUnavailable);
}

const manifestCache=new Map<string,Cached<ManifestFrame[]>>();
export function loadRainViewerManifest(){
 return cachedRequest(manifestCache,manifestUrl,120000,async()=>{
  const response=await rainViewerFetch(manifestUrl);
  if(!response.ok)throw Error(rainViewerUnavailable);
  const frames=parseRainViewerManifest(await response.json());
  if(!frames)throw Error(rainViewerUnavailable);
  return frames;
 });
}

const coverageCache=new Map<string,Cached<boolean>>();
export function loadRainViewerCoverage(airport:MalaysiaAirport){
 return cachedRequest(coverageCache,airport.id,86400000,async()=>{
  const {url,x,y}=rainViewerCoverageSample(airport);
  const image=await loadRainViewerImage(url);
  if(!image)throw Error(rainViewerUnavailable);
  try{
   const canvas=document.createElement('canvas');
   canvas.width=canvas.height=1;
   const context=canvas.getContext('2d');
   if(!context)throw Error(rainViewerUnavailable);
   context.drawImage(image,x,y,1,1,0,0,1,1);
   return context.getImageData(0,0,1,1).data[3]===0;
  }finally{image.close();}
 });
}
