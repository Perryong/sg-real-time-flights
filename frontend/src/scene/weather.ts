import {ArcType, Cartesian3, Color, Credit, GeometryInstance, Material, Matrix4, PolylineGeometry, PolylineMaterialAppearance, Primitive, PrimitiveCollection, Rectangle, Resource, SingleTileImageryProvider, Transforms, type ImageryLayer, type Viewer} from 'cesium';
import {loadRainViewerImage,rainViewerImageCrop,rainViewerImageRow,type RadarMapFrame} from '../data/rainviewer';
import type {WeatherRegionId} from '../data/regions';
import type {WindPoint, WindStation} from '../data/weather';
import {WIND_SPEED_STOPS} from '../data/windScale';
import {buildWindField, rasterWindField, windPaths} from './windField';

// Meteorological bearings describe where wind comes FROM. The arrow and pulse
// travel away from that bearing over the glyph's fixed geographic length.
const windMaterial = `
uniform vec4 color;
uniform float phase;
czm_material czm_getMaterial(czm_materialInput materialInput) {
  czm_material material = czm_getDefaultMaterial(materialInput);
  vec2 st = materialInput.st;
  float shaft = (1.0 - step(0.76, st.s)) * (1.0 - step(0.14, abs(st.t - 0.5)));
  float head = step(0.76, st.s) * (1.0 - step((1.0 - st.s) * 2.08, abs(st.t - 0.5)));
  float pulse = step(0.0, phase) * (1.0 - smoothstep(0.025, 0.1, abs(st.s - phase)));
  material.diffuse = mix(color.rgb, vec3(1.0), pulse * 0.85);
  material.alpha = color.a * max(shaft, head);
  return material;
}`;

function windColor(speed:number):Color {
  return Color.fromCssColorString(speed < 2 ? '#74d8d2' : speed < 5 ? '#f3d37a' : '#f49b79');
}

export function addWindLayer(viewer:Viewer,stations:WindStation[],reducedMotion:boolean):()=>void {
  const glyphs=addWindGlyphs(viewer,stations,reducedMotion,900,90,windColor);
  const stop=glyphs.advance?animateWind(viewer,glyphs.advance):undefined;
  return ()=>{stop?.();glyphs.destroy();};
}

const flowMaterial = `
uniform vec4 color;
uniform float phase;
czm_material czm_getMaterial(czm_materialInput materialInput) {
  czm_material material = czm_getDefaultMaterial(materialInput);
  float group = floor(materialInput.st.s * 0.5);
  float along = materialInput.st.s - 2.0 * group;
  float side = abs(materialInput.st.t - 0.5);
  float fill;
  if (phase < 0.0) {
    float shaft = (1.0 - step(0.68, along)) * (1.0 - smoothstep(0.10, 0.20, side));
    float head = step(0.65, along) * (1.0 - smoothstep(0.0, 0.09, side - (1.0 - along) * 1.4));
    fill = max(shaft, head);
  } else {
    float head = -0.04 + 1.40 * fract(phase + group * 0.618034);
    float age = head - along;
    float tail = smoothstep(-0.03, 0.04, age) * (1.0 - smoothstep(0.06, 0.34, age));
    float ends = smoothstep(0.0, 0.09, along) * (1.0 - smoothstep(0.92, 1.0, along));
    fill = tail * ends * (1.0 - smoothstep(0.11, 0.30, side));
  }
  material.diffuse = color.rgb;
  material.alpha = color.a * fill;
  return material;
}`;

export function addRegionalWindLayer(viewer:Viewer,points:WindPoint[],reducedMotion:boolean,region?:WeatherRegionId) {
  const field=buildWindField(points,region);
  const shade=field.cells.length?addWindShade(viewer,field):undefined;
  const instances=windPaths(field).flatMap((path,index)=>{
    const positions=path.map(({lon,lat})=>Cartesian3.fromDegrees(lon,lat,30));
    const geometry=PolylineGeometry.createGeometry(new PolylineGeometry({positions,width:7,arcType:ArcType.NONE,
      vertexFormat:PolylineMaterialAppearance.VERTEX_FORMAT}));
    const st=geometry?.attributes.st?.values;
    if(!geometry||!(st instanceof Float32Array)) return [];
    // Pack the trail index into the texture coordinate so the shader can stagger pulses in one draw batch.
    for(let i=0;i<st.length;i+=2) st[i]+=2*index;
    return [new GeometryInstance({geometry})];
  });
  const color=new Color(.85,1,1,.88);
  const material=instances.length?new Material({fabric:{type:'RegionalWindFlow',uniforms:{color,phase:reducedMotion?-1:0},source:flowMaterial},translucent:true}):undefined;
  const flow=material?viewer.scene.primitives.add(new Primitive({geometryInstances:instances,
    appearance:new PolylineMaterialAppearance({material}),allowPicking:false,asynchronous:false,compressVertices:false})):undefined;
  // Keep the old point glyph where there is no cell to interpolate.
  const glyphs=field.isolated.length?addWindGlyphs(viewer,field.isolated,reducedMotion,20_000,2_000,
    speed=>Color.fromCssColorString(WIND_SPEED_STOPS[speed<2?0:speed<5?1:speed<10?2:3].color)):undefined;
  const stopAnimation=!reducedMotion&&(material||glyphs?.advance)?animateWind(viewer,elapsed=>{
    if(material) material.uniforms.phase=(material.uniforms.phase+elapsed*.72)%1;
    glyphs?.advance?.(elapsed);
  }):undefined;
  let disposed=false;
  return {
    setRadarVisible(visible:boolean){
      if(shade) shade.alpha=visible ? .29 : .5;
      if(material) material.uniforms.color.alpha=visible ? .54 : .88;
      glyphs?.setOpacity(visible ? .62 : 1);
    },
    destroy(){
      if(disposed) return;
      disposed=true;
      stopAnimation?.();
      glyphs?.destroy();
      if(viewer.isDestroyed()) return;
      if(flow) viewer.scene.primitives.remove(flow);
      if(shade) viewer.imageryLayers.remove(shade,true);
    },
  };
}

function circularFootprint(context:CanvasRenderingContext2D,wind:boolean) {
  const {width,height}=context.canvas;
  context.save();
  context.scale(width,height);
  const fade=context.createRadialGradient(.5,.5,0,.5,.5,.5);
  fade.addColorStop(0,'white');
  fade.addColorStop(wind ? .44 : .985,'white');
  if(wind) fade.addColorStop(.68,'rgba(255,255,255,.27)');
  fade.addColorStop(wind ? .84 : 1,'transparent');
  context.globalCompositeOperation='destination-in';
  context.fillStyle=fade;
  context.fillRect(0,0,1,1);
  context.globalCompositeOperation='source-over';
  context.beginPath();
  context.arc(.5,.5,.498,0,2*Math.PI);
  if(wind){
    context.globalCompositeOperation='destination-over';
    context.fillStyle='rgba(137,161,172,.16)';
    context.fill();
    context.globalCompositeOperation='source-over';
  }
  context.lineWidth=.003;
  context.strokeStyle=wind ? '#64d9d2' : '#b3ccd5';
  context.stroke();
  context.restore();
}

function addWindShade(viewer:Viewer,field:ReturnType<typeof buildWindField>):ImageryLayer|undefined {
  const size=384;
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=size;
  const context=canvas.getContext('2d');
  if(!context) return;
  const image=context.createImageData(size,size);
  image.data.set(rasterWindField(field,size));
  context.putImageData(image,0,0);
  circularFootprint(context,true);
  const {west,south,east,north}=field.bounds;
  const provider=new SingleTileImageryProvider({url:canvas.toDataURL(),tileWidth:size,tileHeight:size,
    rectangle:Rectangle.fromDegrees(west,south,east,north)});
  // The three base maps keep their indices. Radar can already be at index 3.
  const layer=viewer.imageryLayers.addImageryProvider(provider,Math.min(3,viewer.imageryLayers.length));
  layer.alpha=.5;
  return layer;
}

function animateWind(viewer:Viewer,advance:(seconds:number)=>void):()=>void {
  let previous=performance.now();
  const reset=()=>{previous=performance.now();};
  document.addEventListener('visibilitychange',reset);
  const remove=viewer.scene.preUpdate.addEventListener(()=>{
    const now=performance.now();
    const elapsed=Math.min(100,Math.max(0,now-previous))/1000;
    previous=now;
    if(!document.hidden) advance(elapsed);
  });
  return ()=>{
    document.removeEventListener('visibilitychange',reset);
    remove();
  };
}

function addWindGlyphs(viewer:Viewer,points:WindPoint[],reducedMotion:boolean,arrowLength:number,calmRadius:number,colorAt:(speed:number)=>Color) {
  const collection = viewer.scene.primitives.add(new PrimitiveCollection());
  const animated:Array<{material:Material;speed:number}> = [];
  const materials:Material[]=[];
  for (const point of points) {
    const transform = Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(point.lon,point.lat,25));
    const world = (east:number,north:number)=>Matrix4.multiplyByPoint(transform,new Cartesian3(east,north,0),new Cartesian3());
    const color = colorAt(point.speed_mps);
    let positions:Cartesian3[];
    let material:Material;
    if (point.speed_mps === 0) {
      // A calm wind has no meaningful direction.
      positions = Array.from({length:24},(_,i)=>world(Math.sin(i*Math.PI/12)*calmRadius,Math.cos(i*Math.PI/12)*calmRadius));
      positions.push(Cartesian3.clone(positions[0]));
      material = Material.fromType('Color',{color});
    } else {
      const toward = (point.from_deg+180)*Math.PI/180;
      positions = [world(0,0),world(Math.sin(toward)*arrowLength,Math.cos(toward)*arrowLength)];
      material = new Material({fabric:{type:'StationWind',uniforms:{color,phase:reducedMotion?-1:0},source:windMaterial},translucent:true});
      if (!reducedMotion) animated.push({material,speed:point.speed_mps});
    }
    materials.push(material);
    collection.add(new Primitive({
      geometryInstances:new GeometryInstance({geometry:new PolylineGeometry({positions,width:point.speed_mps===0?2:12,vertexFormat:PolylineMaterialAppearance.VERTEX_FORMAT})}),
      appearance:new PolylineMaterialAppearance({material}),
      allowPicking:false,
      asynchronous:false,
    }));
  }
  let disposed = false;
  return {
    advance:animated.length?(elapsed:number)=>{
      for(const {material,speed} of animated) material.uniforms.phase=(material.uniforms.phase+elapsed*(0.1+Math.min(speed,30)*0.015))%1;
    }:undefined,
    setOpacity(opacity:number){
      for(const material of materials) material.uniforms.color.alpha=opacity;
    },
    destroy(){
      if(disposed) return;
      disposed=true;
      if(!viewer.isDestroyed()) viewer.scene.primitives.remove(collection);
    },
  };
}

async function radarProvider(frame:RadarMapFrame,signal:AbortSignal) {
  const rainViewer='source' in frame;
  const image=rainViewer?await loadRainViewerImage(frame.url,signal):await new Resource(frame.url).fetchImage();
  if(image===null) return null;
  if(!image) throw new Error('Radar image unavailable');
  const canvas=document.createElement('canvas');
  canvas.width=image.width;
  canvas.height=image.height;
  try {
    signal.throwIfAborted();
    const context=canvas.getContext('2d');
    if(!context) throw new Error('Radar canvas unavailable');
    if(rainViewer) {
      const {left,width}=rainViewerImageCrop(frame);
      const latitudeStep=(frame.north-frame.south)/canvas.height;
      let top=rainViewerImageRow(frame,frame.north);
      for(let y=0;y<canvas.height;y++) {
        const bottom=rainViewerImageRow(frame,frame.north-(y+1)*latitudeStep);
        context.drawImage(image,left,top,width,bottom-top,0,y,canvas.width,1);
        top=bottom;
      }
    } else {
      context.drawImage(image,0,0);
    }
    circularFootprint(context,false);
  } finally {
    if('close' in image) image.close();
  }
  const provider=new SingleTileImageryProvider({
    url:frame.url,tileWidth:canvas.width,tileHeight:canvas.height,
    rectangle:Rectangle.fromDegrees(frame.west,frame.south,frame.east,frame.north),
    credit:rainViewer?undefined:new Credit('<a href="https://data.gov.sg/datasets/d_418e9ac3414fd927b7405631e0a7bc82/view">Rain radar: Meteorological Service Singapore / NEA</a>',true),
  });
  provider.requestImage=async()=>canvas;
  return provider;
}

export function addRadarLayer(viewer:Viewer,frame:RadarMapFrame,opacity:number,onError:RadarTarget['onError']):()=>void {
  const controller=createRadarLayerController(viewer);
  controller.show(frame,opacity,()=>{},onError);
  return controller.destroy;
}

type RadarTarget = {
  frame:RadarMapFrame;
  region:WeatherRegionId;
  key:string;
  opacity:number;
  onReady:(at:number|null)=>void;
  onError:(reason?:'missing')=>void;
};

export function createRadarLayerController(viewer:Viewer) {
  const cache = new Map<string,SingleTileImageryProvider>();
  let disposed = false;
  let target:RadarTarget|null = null;
  let pending:{key:string;abort:AbortController}|null = null;
  let visible:{key:string;region:WeatherRegionId;layer:ImageryLayer;removeError:()=>void}|null = null;

  function cancelPending() {
    pending?.abort.abort();
    pending = null;
  }

  function removeVisible() {
    if (!visible) return;
    visible.removeError();
    if (!viewer.isDestroyed()) viewer.imageryLayers.remove(visible.layer,true);
    visible = null;
  }

  function destroy() {
    if (disposed) return;
    disposed = true;
    target = null;
    cancelPending();
    removeVisible();
    // SingleTileImageryProvider has no destroy method. Dropping references lets
    // its decoded image be collected; destroying the layer releases GPU resources.
    cache.clear();
  }

  function fail() {
    if (disposed || viewer.isDestroyed() || !target) return;
    const failed = target;
    target = null;
    cancelPending();
    removeVisible();
    failed.onReady(null);
    failed.onError();
  }

  function display(provider:SingleTileImageryProvider,current:RadarTarget) {
    const {key,region} = current;
    cache.delete(key);
    cache.set(key,provider);
    if (cache.size > 13) {
      const oldest = cache.keys().next();
      if (!oldest.done) cache.delete(oldest.value);
    }
    if (visible?.key !== key) {
      // Remove first so there is never more than one radar layer, even during
      // collection events. Appending preserves base imagery indices 0–2.
      removeVisible();
      const layer = viewer.imageryLayers.addImageryProvider(provider);
      const removeError = provider.errorEvent.addEventListener(()=>{
        cache.delete(key);
        fail();
      });
      visible = {key,region,layer,removeError};
    }
    visible.layer.alpha = current.opacity;
    current.onReady(current.frame.observed_at);
  }

  function show(frame:RadarMapFrame|null,opacity:number,onReady:RadarTarget['onReady'],onError:RadarTarget['onError']) {
    if (disposed) return;
    if (viewer.isDestroyed()) {destroy();return;}
    if (!frame) {
      target = null;
      cancelPending();
      removeVisible();
      onReady(null);
      return;
    }
    const region='source' in frame?frame.region:'singapore';
    if (visible && visible.region!==region) {
      removeVisible();
      onReady(null);
    }
    const key=`${region}:${frame.url}`;
    target = {frame,region,key,opacity:Math.max(0,Math.min(1,opacity)),onReady,onError};
    if (visible) visible.layer.alpha=target.opacity;
    const cached = cache.get(key);
    if (cached) {
      cancelPending();
      display(cached,target);
      return;
    }
    // Opacity/callback changes share the in-flight image and use the latest
    // target when it resolves. Superseded loads never enter the decoded cache.
    if (pending?.key === key) return;
    cancelPending();
    const load = {key,abort:new AbortController()};
    pending = load;
    void radarProvider(frame,load.abort.signal).then(provider=>{
      if (disposed || pending !== load) return;
      if (viewer.isDestroyed()) {destroy();return;}
      pending = null;
      if (!target) return;
      if (provider) display(provider,target);
      else target.onError('missing');
    },()=>{
      if (disposed || pending !== load) return;
      if (viewer.isDestroyed()) {destroy();return;}
      fail();
    });
  }

  return {show,destroy};
}
