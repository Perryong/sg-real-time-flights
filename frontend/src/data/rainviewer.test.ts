import {expect,it} from 'vitest';
import {getRegion} from './regions';
import {parseRainViewerManifest,rainViewerCoverageSample,rainViewerFrames,rainViewerImageCrop,rainViewerImageRow} from './rainviewer';

const host='https://tilecache.rainviewer.com';
const now=1795940401;
const senai=getRegion('my-wmkj').airport!;

it('accepts public radar paths, skips malformed entries and sorts the last 60 minutes without filling gaps',()=>{
 const recent={time:1795940400,path:'/v2/radar/9aba6bbd28c0'};
 const first={time:1795938000,path:'/v2/radar/72b4d7678046'};
 const manifest=parseRainViewerManifest({host,radar:{past:[recent,{time:now+600,path:'/v2/radar/future'},first,
  {time:1795936800,path:'/v2/radar/expired'},first,{time:1795939800,path:'/v2/radar/../other'},
  {time:'1795939200',path:'/v2/radar/incorrect'}]}});
 expect(manifest).not.toBeNull();
 const frames=rainViewerFrames(manifest!,senai,now);
 expect(frames.map(f=>f.observed_at)).toEqual([first.time,recent.time]);
 expect(frames[1]).toMatchObject({region:'my-wmkj',source:'rainviewer',url:`${host}${recent.path}/512/6/1.641310/103.669998/2/1_0.png`});
 expect(parseRainViewerManifest({host:'https://tilecache.rainviewer.com.example.org',radar:{past:[recent]}})).toBeNull();
});

it('uses z7 XYZ coverage and maps the exact airport coordinate into the coverage image',()=>{
 expect(rainViewerCoverageSample(senai)).toEqual({url:`${host}/v2/coverage/0/512/7/100/63/0/0_0.png`,x:440,y:213});
});

it('crops around the airport and maps the north and south edges through Web Mercator',()=>{
 const frames=rainViewerFrames([{time:1795940400,path:'/v2/radar/sample'}],senai,now);
 const frame=frames[0];
 const crop=rainViewerImageCrop(frame);
 expect((frame.west+frame.east)/2).toBeCloseTo(senai.lon,5);
 expect((frame.south+frame.north)/2).toBeCloseTo(senai.lat,5);
 expect(crop.left+crop.width/2).toBeCloseTo(256,4);
 expect(rainViewerImageRow(frame,senai.lat)).toBeCloseTo(256,4);
 expect(rainViewerImageRow(frame,frame.north)).toBeCloseTo(92,0);
 expect(rainViewerImageRow(frame,frame.south)).toBeCloseTo(420,0);
});
