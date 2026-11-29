// @vitest-environment jsdom
import {expect,it} from 'vitest';
import {EntityCollection,JulianDate,Cartesian3} from 'cesium';
import {AircraftLayer} from './aircraft';
import {track} from '../data/testHelpers';
it('keeps the followed model visible at cruise altitude and holds its last valid pose',()=>{
 let now=1020;
 const viewer={entities:new EntityCollection(),camera:{positionCartographic:{height:13000}},scene:{primitives:{add:(x:unknown)=>x,remove:()=>true}}};
 const layer=new AircraftLayer(viewer as never,()=>now);
 const t=track([1000,1020]);for(const o of t.history)o.alt_geom_m=12500;t.latest=t.history[1];
 layer.update([t],t.id,true,false,t.id);
 const entity=layer.entities.get(t.id)!;
 const pose=entity.position!.getValue(JulianDate.now())!;
 expect(entity.model!.show!.getValue(JulianDate.now())).toBe(true);
 expect(layer.followFrame?.altitude).toBe(12500);
 now=1041;t.latest={...t.latest,lat:5,lon:99,alt_geom_m:5000};
 layer.update([t],t.id,true,false,t.id);
 expect(Cartesian3.equals(entity.position!.getValue(JulianDate.now()),pose)).toBe(true);
 layer.update([t],t.id,true,false,null);
 expect(layer.followFrame).toBeNull();
 expect(entity.model!.show!.getValue(JulianDate.now())).toBe(false);
 layer.clear();
});
it('uses the same A320 for every reported type on the map and in Follow',()=>{
 const viewer={entities:new EntityCollection(),camera:{positionCartographic:{height:1000}},scene:{primitives:{add:(x:unknown)=>x,remove:()=>true}}};
 const layer=new AircraftLayer(viewer as never,()=>1000);
 const tracks=['C172','A320','B77W','H145','AT76',null].map((type,index)=>{
   const t=track([1000]);
   t.id += index;
   t.latest.aircraft_type=type;
   return t;
 });
 for(const follow of [null,...tracks.map(t=>t.id)]) {
   layer.update(tracks,follow,true,false,follow);
   for(const t of tracks) {
     const model=layer.entities.get(t.id)!.model!;
     expect(model.uri!.getValue(JulianDate.now()).url).toContain('airbus-a320-200.glb');
     expect(model.scale!.getValue(JulianDate.now())).toBe(1);
   }
 }
 layer.modelUnavailable('airbus-a320-200.glb');
 for(const t of tracks) {
   expect(layer.entities.get(t.id)!.model!.uri!.getValue(JulianDate.now()).url).toContain('generic-aircraft.glb');
 }
 layer.clear();
});
it('switches the followed target to a marker when the generic model is unavailable',()=>{
 const viewer={entities:new EntityCollection(),camera:{positionCartographic:{height:1000}},scene:{primitives:{add:(x:unknown)=>x,remove:()=>true}}};
 const layer=new AircraftLayer(viewer as never,()=>1000),t=track([1000]);
 layer.update([t],t.id,true,false,t.id);
 const entity=layer.entities.get(t.id)!;
 layer.models=false;
 expect(entity.billboard!.show!.getValue(JulianDate.now())).toBe(true);
 expect(entity.model!.show!.getValue(JulianDate.now())).toBe(false);
 layer.clear();
});
