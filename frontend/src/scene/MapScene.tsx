import { useEffect, useRef, useState, type PointerEvent } from "react";
import {
  Viewer,
  Rectangle,
  Cartesian3,
  Cartesian2,
  Matrix4,
  Transforms,
  SkyAtmosphere,
  Credit,
  Cartographic,
  LabelStyle,
  VerticalOrigin,
  Color,
  UrlTemplateImageryProvider,
  ImageryLayer,
  SceneTransforms,
  ScreenSpaceEventHandler,
  ScreenSpaceEventType,
  HeadingPitchRange,
  Math as CMath,
  EllipsoidTerrainProvider,
  EllipsoidalOccluder,
  JulianDate,
  CustomDataSource,
  PerspectiveFrustum,
} from "cesium";
import {nearbyAircraft,type ObserverPin} from "../data/observer";
import type {SkyAim} from "../components/ObserverPanel";
import type { Airport, Track } from "../data/types";
import { addAirport } from "./airport";
import { AircraftLayer } from "./aircraft";
import {type FollowCamera} from "../data/follow";
import type {FollowStyle} from "../components/FollowPanel";
import { guardCameraDoubleClick } from "./cameraGuard";
import type {} from "./performance";
import {modelFiles} from "../data/aircraftModels";
import {addFollowEnvironment,satelliteBackdrop} from "./environment";
import { DarkMapProvider } from "./imagery";
import {addRegionalWindLayer,createRadarLayerController} from "./weather";
import type {RadarMapFrame} from "../data/rainviewer";
import type {RegionalWindWeather} from "../data/weather";
import {airportCodes,malaysiaWindAreas,type Region} from "../data/regions";
import type { Journey } from "../journey/types";
import { drawJourney, fitJourneyCamera, journeyPosition, markJourneyPoint } from "./journey";
import { fitMapCamera } from "./cameraFit";
import { windFootprint } from "./windField";

const regionalZoomLimit = 3_000_000;
const visibilityPosition = new Cartographic();
const nationwideWindRims=malaysiaWindAreas.flatMap(area=>{
  const {west,south,east,north}=windFootprint(area.id).bounds;
  return Array.from({length:36},(_,i)=>{
    const angle=i*Math.PI/18;
    return Cartesian3.fromDegrees((west+east+(east-west)*Math.cos(angle))/2,(south+north+(north-south)*Math.sin(angle))/2);
  });
});

function trackInView(rectangle: Rectangle, track: Track) {
  const { lon, lat } = track.latest;
  return Rectangle.contains(rectangle, Cartographic.fromDegrees(lon, lat, 0, visibilityPosition));
}

// Fit geographic bounds through Cesium's camera API so the shorter screen
// dimension contains the region in both widescreen and portrait layouts.
function regionExtent(region:Region){
 const latSpan=region.radius/111.195*1.08,lonSpan=latSpan/Math.cos(region.lat*Math.PI/180);
 return Rectangle.fromDegrees(region.lon-lonSpan,region.lat-latSpan,region.lon+lonSpan,region.lat+latSpan);
}
export type CameraAction = (
  | { kind: "overview" | "wind-overview" | "north" | "in" | "out" | "runway" | "airport" | "pin" | "place"; id?: string }
  | { kind: "locate"; id: string }
) & { nonce: number };

function locateMapPoint(viewer: Viewer, position: Cartesian3) {
  const { camera, scene } = viewer;
  const canvas = scene.canvas;
  const bounds = canvas.getBoundingClientRect();
  camera.cancelFlight();
  const projected = SceneTransforms.worldToWindowCoordinates(scene, position);
  const globe = new EllipsoidalOccluder(scene.globe.ellipsoid, camera.positionWC);
  const markerOffsets = [[0, 0], [-24, -15], [24, -15], [-24, 30], [24, 30]];
  const markerFits = (x: number, y: number) => markerOffsets.every(([dx, dy]) =>
    document.elementFromPoint(x + dx, y + dy) === canvas,
  );
  if (projected && globe.isPointVisible(position) && markerFits(bounds.left + projected.x, bounds.top + projected.y)) return;

  const centerFirstFractions = [0.5, 0.375, 0.625, 0.25, 0.75, 0.125, 0.875, 0.0625, 0.9375];
  const focus = new Cartesian2(bounds.width / 2, bounds.height / 2);
  for (const row of centerFirstFractions) {
    const y = row * bounds.height;
    const column = centerFirstFractions.find(f => markerFits(bounds.left + f * bounds.width, bounds.top + y));
    if (column !== undefined) {
      focus.x = column * bounds.width;
      focus.y = y;
      break;
    }
  }

  const pitch = Math.min(camera.pitch, CMath.toRadians(-35));
  const altitude = Cartographic.fromCartesian(position).height;
  const range = Math.max(3000, camera.positionCartographic.height - altitude) / -Math.sin(pitch);
  camera.lookAt(position, new HeadingPitchRange(camera.heading, pitch, range));
  camera.lookAtTransform(Matrix4.IDENTITY);

  // Translate the camera so the point projects into the gap between panels.
  const ray = camera.getPickRay(focus);
  if (!ray) return;
  const depth = range / Cartesian3.dot(ray.direction, camera.directionWC);
  const offset = Cartesian3.multiplyByScalar(ray.direction, depth, new Cartesian3());
  Cartesian3.subtract(position, offset, camera.position);
}

function usableMapViewport(canvas: HTMLCanvasElement) {
  const { left, top, width, height } = canvas.getBoundingClientRect();
  const gridSize = 20;
  const open = Array.from({ length: gridSize }, (_, row) =>
    Array.from({ length: gridSize }, (_, col) =>
      document.elementFromPoint(left + width * (col + 0.5) / gridSize, top + height * (row + 0.5) / gridSize) === canvas,
    ),
  );
  let best = { left: 0, top: 0, right: 1, bottom: 1 }, bestArea = 0;
  for (let firstRow = 0; firstRow < gridSize; firstRow++) {
    const available = Array<boolean>(gridSize).fill(true);
    for (let row = firstRow; row < gridSize; row++) {
      let firstCol = 0;
      for (let col = 0; col < gridSize; col++) {
        available[col] = available[col] && open[row][col];
        if (!available[col]) {
          firstCol = col + 1;
          continue;
        }
        const area = (col - firstCol + 1) * (row - firstRow + 1);
        if (area > bestArea) {
          bestArea = area;
          best = { left: firstCol / gridSize, top: firstRow / gridSize, right: (col + 1) / gridSize, bottom: (row + 1) / gridSize };
        }
      }
    }
  }
  return best;
}

function WindOverlay({viewer,field,reducedMotion,radarVisible}:{
  viewer:Viewer;field:RegionalWindWeather;reducedMotion:boolean;radarVisible:boolean;
}) {
  const layer=useRef<ReturnType<typeof addRegionalWindLayer>|null>(null);
  useEffect(()=>{
    if(viewer.isDestroyed())return;
    const wind=addRegionalWindLayer(viewer,field.points,reducedMotion,field.region);
    layer.current=wind;
    return()=>{wind.destroy();layer.current=null;};
  },[viewer,field,reducedMotion]);
  useEffect(()=>{
    layer.current?.setRadarVisible(radarVisible);
  },[viewer,field,reducedMotion,radarVisible]);
  return null;
}
interface Props {
  windFields:RegionalWindWeather[];
  windOverview:boolean;
  radarFrame:RadarMapFrame|null;
  radarOpacity:number;
  onRadarError:(reason?:'missing')=>void;
  onRadarReady:(at:number|null)=>void;
  region:Region;
  followCamera:FollowCamera;
  onFollowOrbit:(orbitDelta:number,elevationDelta:number)=>void;
  followStyle:FollowStyle;
  onSatelliteUnavailable:()=>void;
  observer:ObserverPin|null;
  placing:boolean;
  skyAim:SkyAim;
  onPin:(pin:ObserverPin)=>void;
  airport: Airport | null;
  tracks: Track[];
  selected: string | null;
  journey?: Journey | null;
  journeySelectedTime?: number | null;
  journeyLocateRequest?: number;
  journeyFitRequest?: number;
  follow: boolean;
  night: boolean;
  view: "overhead" | "3d" | "sky";
  trails: boolean;
  geometry: boolean;
  action: CameraAction;
  getNow: () => number;
  onSelect: (id: string) => void;
  onError: (message: string) => void;
  onReady: () => void;
  onUnavailable: () => void;
  onVisibleCount: (n: number) => void;
}
export default function MapScene(props: Props) {
  const regionalExtent=regionExtent(props.region);
  const container = useRef<HTMLDivElement>(null),
    viewerRef = useRef<Viewer | null>(null),
    layer = useRef<AircraftLayer | null>(null),
    latest = useRef(props),
    [ready, setReady] = useState(false);
  const radarLayer=useRef<ReturnType<typeof createRadarLayerController>|null>(null);
  const journeyLayer = useRef<CustomDataSource | null>(null);
  const appliedJourneyFit = useRef(0);
  const journeyPoints = props.journey?.points;
  const hasJourneyPoints = Boolean(journeyPoints?.length);
  const selectedJourneyPoint = props.journeySelectedTime == null ? undefined :
    journeyPoints?.find(point => point.time === props.journeySelectedTime);
  const orbitPointer = useRef<{ id: number; anchorX: number; anchorY: number } | null>(null);
  // Cesium can interpret a drag that returns to its starting point as a click.
  const suppressSelection = useRef(false);
  const [reducedMotion,setReducedMotion]=useState(()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  latest.current = props;

  function startOrbit(event: PointerEvent<HTMLDivElement>) {
    const canvas = viewerRef.current?.scene.canvas;
    if (!event.isPrimary || event.button !== 0 || !canvas || event.target !== canvas) return;
    if (orbitPointer.current && orbitPointer.current.id !== event.pointerId) return;
    suppressSelection.current = false;
    if (!props.follow || !props.selected) return;
    orbitPointer.current = { id: event.pointerId, anchorX: event.clientX, anchorY: event.clientY };
  }

  function moveOrbit(event: PointerEvent<HTMLDivElement>) {
    const pointer = orbitPointer.current;
    if (pointer?.id !== event.pointerId || !props.follow) return;
    const x = event.clientX - pointer.anchorX;
    const y = event.clientY - pointer.anchorY;
    if (!suppressSelection.current && Math.hypot(x, y) < 5) return;
    suppressSelection.current = true;
    const degreesPerPixel = 0.5;
    const orbit = Math.trunc(x * degreesPerPixel);
    const elevation = Math.trunc(y * degreesPerPixel);
    pointer.anchorX += orbit / degreesPerPixel;
    pointer.anchorY += elevation / degreesPerPixel;
    if (orbit || elevation) props.onFollowOrbit(orbit, elevation);
  }

  function cancelOrbit() {
    if (!orbitPointer.current) return;
    orbitPointer.current = null;
    suppressSelection.current = true;
  }

  function endOrbit(event: PointerEvent<HTMLDivElement>) {
    if (orbitPointer.current?.id !== event.pointerId) return;
    if (event.type !== "pointerup") {
      cancelOrbit();
      const canvas = viewerRef.current?.scene.canvas;
      if (event.type === "pointercancel" && canvas?.hasPointerCapture(event.pointerId)) {
        canvas.releasePointerCapture(event.pointerId);
      }
      return;
    }
    if (event.button !== 0) return;
    moveOrbit(event);
    orbitPointer.current = null;
  }

  useEffect(()=>{
    const media=window.matchMedia('(prefers-reduced-motion: reduce)');
    const change=()=>setReducedMotion(media.matches);
    media.addEventListener('change',change);
    return ()=>media.removeEventListener('change',change);
  },[]);
  useEffect(()=>{
    const viewer=viewerRef.current;
    if(!ready||!viewer||viewer.isDestroyed())return;
    const controller=createRadarLayerController(viewer);radarLayer.current=controller;
    return()=>{controller.destroy();radarLayer.current=null};
  },[ready]);
  useEffect(()=>{
    radarLayer.current?.show(props.radarFrame,props.radarOpacity,props.onRadarReady,props.onRadarError);
  },[ready,props.radarFrame,props.radarOpacity,props.onRadarReady,props.onRadarError]);
  useEffect(() => {
    if (!container.current) return;
    const modelAbort = new AbortController();
    const metrics = window.__changiBenchmark;
    let contextLost: (() => void) | undefined;
    let viewer: Viewer;
    let handler: ScreenSpaceEventHandler | undefined;
    try {
      viewer = new Viewer(container.current, {
        showRenderLoopErrors: false,
        animation: false,
        timeline: false,
        baseLayerPicker: false,
        geocoder: false,
        homeButton: false,
        sceneModePicker: false,
        navigationHelpButton: false,
        fullscreenButton: false,
        infoBox: false,
        selectionIndicator: false,
        baseLayer: false,
        terrainProvider: new EllipsoidTerrainProvider(),
        shouldAnimate: false,
        skyBox: false,
        skyAtmosphere: new SkyAtmosphere(),
        requestRenderMode: false,
      });
      viewerRef.current = viewer;
      guardCameraDoubleClick(viewer.screenSpaceEventHandler,()=>latest.current.view==='sky'||latest.current.placing||latest.current.follow);
      viewer.resolutionScale = Math.min(window.devicePixelRatio, 1.5);
      viewer.scene.postProcessStages.fxaa.enabled=true;
      viewer.scene.backgroundColor = Color.fromCssColorString("#08141e");
      viewer.scene.globe.baseColor = Color.fromCssColorString("#102833");
      viewer.scene.globe.showGroundAtmosphere = false;
      viewer.scene.screenSpaceCameraController.minimumZoomDistance = 200;
      viewer.scene.screenSpaceCameraController.maximumZoomDistance = regionalZoomLimit;
      const options = {
        url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
        maximumLevel: 18,
        credit: "© OpenStreetMap contributors · map colors adapted",
      };
      const imagery = new DarkMapProvider(options);
      const dayImagery = new UrlTemplateImageryProvider(options);
      imagery.errorEvent.addEventListener(() =>
        latest.current.onError(
          "Map imagery is unavailable. Airport geometry remains visible.",
        ),
      );
      viewer.imageryLayers.add(new ImageryLayer(imagery, { brightness: 0.8 }));
      viewer.imageryLayers.add(new ImageryLayer(dayImagery, { show: false }));
      const satellite=new UrlTemplateImageryProvider({
        url:satelliteBackdrop.url,maximumLevel:13,
        credit:new Credit(satelliteBackdrop.credit,true),
      });
      satellite.errorEvent.addEventListener(()=>{
        if(latest.current.follow&&latest.current.followStyle==='satellite'){
          latest.current.onSatelliteUnavailable();
          latest.current.onError('Satellite imagery unavailable; showing the day map.');
        }
      });
      viewer.imageryLayers.add(new ImageryLayer(satellite,{show:false}));
      viewer.camera.setView({
        destination: regionalExtent,
        orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 },
      });
      layer.current = new AircraftLayer(viewer, () => latest.current.getNow(),message=>latest.current.onError(message));
      journeyLayer.current = new CustomDataSource("selected-journey");
      void viewer.dataSources.add(journeyLayer.current);
      modelFiles.forEach(file=>fetch(`${import.meta.env.BASE_URL}models/${file}`, { signal: modelAbort.signal })
        .then(async (r) => {
          if (!r.ok) throw Error();
          const bytes = await r.arrayBuffer();
          if (new DataView(bytes).getUint32(0, true) !== 0x46546c67)
            throw Error();
        })
        .catch(() => {
          if (!modelAbort.signal.aborted) {
            layer.current?.modelUnavailable(file);
          }
        }));
      handler = new ScreenSpaceEventHandler(viewer.scene.canvas);
      handler.setInputAction((click: { position: any }) => {
        if (suppressSelection.current) return;
        if(latest.current.placing){
          const point=viewer.camera.pickEllipsoid(click.position,viewer.scene.globe.ellipsoid);
          if(point){const c=Cartographic.fromCartesian(point);latest.current.onPin({lat:CMath.toDegrees(c.latitude),lon:CMath.toDegrees(c.longitude),height:2})}
          return;
        }
        let picked = viewer.scene.pick(click.position);
        if (picked?.id?.id && journeyLayer.current?.entities.contains(picked.id)) {
          picked = viewer.scene.drillPick(click.position).find(hit => layer.current?.tracks.has(hit?.id?.id));
        }
        if (picked?.id?.id && layer.current?.tracks.has(picked.id.id)) latest.current.onSelect(picked.id.id);
      }, ScreenSpaceEventType.LEFT_CLICK);
      let failed = false;
      const failRenderer = (message: string) => {
        if (failed) return;
        failed = true;
        cancelOrbit();
        viewer.trackedEntity = undefined;
        viewer.useDefaultRenderLoop = false;
        if (metrics) {
          metrics.failed = true;
          metrics.ready = false;
        }
        setReady(false);
        latest.current.onUnavailable();
        latest.current.onError(message);
      };
      contextLost = () =>
        failRenderer(
          "WebGL context lost. Follow stopped; reload to restore the map. The traffic list remains available.",
        );
      viewer.scene.canvas.addEventListener("webglcontextlost", contextLost);
      viewer.scene.renderError.addEventListener((_scene, error) =>
        failRenderer(
          "3D rendering interrupted. Follow stopped. The traffic list remains available. " +
            String(error).slice(0, 100),
        ),
      );
      if (metrics) {
        metrics.ready = true;
        const pixel = new Cartesian2(), intersection = new Cartesian3(), coordinates = new Cartographic();
        viewer.scene.postRender.addEventListener(() => {
          if (metrics.failed) return;
          const now = performance.now();
          metrics.lastRender = now;
          metrics.cameraHeight = viewer.camera.positionCartographic.height;
          pixel.x = viewer.scene.canvas.clientWidth / 2;
          pixel.y = viewer.scene.canvas.clientHeight / 2;
          const ellipsoid = viewer.scene.globe.ellipsoid;
          const target = viewer.camera.pickEllipsoid(pixel, ellipsoid, intersection);
          if (target) {
            Cartographic.fromCartesian(target, ellipsoid, coordinates);
            metrics.cameraCenter = { lat: CMath.toDegrees(coordinates.latitude), lon: CMath.toDegrees(coordinates.longitude) };
          } else delete metrics.cameraCenter;
          if (metrics.frames.length < 60000) metrics.frames.push(now);
          metrics.aircraftCount = layer.current?.entities.size ?? 0;
          const frame = layer.current?.followFrame;
          if (latest.current.follow && frame) {
            const origin = Cartesian3.fromDegrees(frame.lon, frame.lat, frame.placementAltitude);
            const local = Matrix4.inverseTransformation(Transforms.eastNorthUpToFixedFrame(origin), new Matrix4());
            const offset = Matrix4.multiplyByPoint(local, viewer.camera.positionWC, new Cartesian3());
            metrics.followOffset = { east: offset.x, north: offset.y, up: offset.z };
          } else {
            delete metrics.followOffset;
          }
          const rect = viewer.camera.computeViewRectangle();
          const visibleTracks = rect ? latest.current.tracks.filter(t => trackInView(rect, t)) : [];
          metrics.visibleCount = visibleTracks.length;
          if (metrics.visibleAircraftIds) {
            const entities = layer.current?.entities;
            metrics.visibleAircraftIds = visibleTracks.filter(track => entities?.has(track.id)).map(track => track.id);
          }
        });
      }
      viewer.camera.moveEnd.addEventListener(() => {
        const rectangle = viewer.camera.computeViewRectangle();
        if (!rectangle) return;
        latest.current.onVisibleCount(
          latest.current.tracks.filter(t => trackInView(rectangle, t)).length,
        );
      });
      setReady(true);
      latest.current.onReady();
    } catch (e) {
      if (metrics) {
        metrics.failed = true;
        metrics.ready = false;
      }
      latest.current.onUnavailable();
      container.current?.replaceChildren();
      latest.current.onError(
        "WebGL is unavailable. You can still search and inspect aircraft in the traffic list.",
      );
      return;
    }
    return () => {
      modelAbort.abort();
      if (contextLost)
        viewer.scene.canvas.removeEventListener(
          "webglcontextlost",
          contextLost,
        );
      if (metrics) metrics.ready = false;
      handler?.destroy();
      layer.current?.clear();
      layer.current = null;
      journeyLayer.current = null;
      if (!viewer.isDestroyed()) viewer.destroy();
      viewerRef.current = null;
    };
  }, []);
  useEffect(() => {
    const v = viewerRef.current;
    if (!v || !props.airport || !ready) return;
    const entities = addAirport(v, props.airport);
    return () => {
      if (!v.isDestroyed()) entities.forEach((e) => v.entities.remove(e));
    };
  }, [props.airport, ready]);
  useEffect(() => {
    if (ready) {
      const sceneTracks=props.view==='sky'&&props.observer
        ? nearbyAircraft(props.observer,props.tracks,props.getNow()).filter(t=>t.elevation!==null&&t.elevation>=0).map(t=>t.track) : props.tracks;
      layer.current?.update(sceneTracks, props.selected, props.trails, props.view==='sky',props.follow?props.selected:null);
      const rect = viewerRef.current?.camera.computeViewRectangle();
      if (rect)
        props.onVisibleCount(
          props.tracks.filter(t => trackInView(rect, t)).length,
        );
    }
  }, [props.tracks, props.selected, props.trails, props.view, props.observer, props.follow, ready]);
  useEffect(()=>{
    const v=viewerRef.current;if(!v||!ready||!props.follow||!props.selected)return;
    const frustum=v.camera.frustum;
    const priorFov="fov" in frustum?frustum.fov:null;
    if("fov" in frustum)frustum.fov=CMath.toRadians(45);
    const prior={destination:Cartesian3.clone(v.camera.positionWC),orientation:{direction:Cartesian3.clone(v.camera.directionWC),up:Cartesian3.clone(v.camera.upWC)}};
    v.camera.cancelFlight();v.trackedEntity=undefined;
    v.scene.screenSpaceCameraController.enableInputs=false;
    const update=()=>{
      const p=latest.current,t=p.tracks.find(t=>t.id===p.selected),l=layer.current;
      if(!t||!l)return;
      l.displayed(t);
      const frame=l.followFrame;if(!frame)return;
      const {distance,orbit,elevation}=p.followCamera,azimuth=CMath.toRadians((frame.heading??0)+180+orbit),tilt=CMath.toRadians(elevation);
      const offset=new Cartesian3(Math.sin(azimuth)*distance*Math.cos(tilt),Math.cos(azimuth)*distance*Math.cos(tilt),distance*Math.sin(tilt));
      v.camera.lookAtTransform(Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(frame.lon,frame.lat,frame.placementAltitude)),offset);
    };
    const remove=v.scene.preRender.addEventListener(update);update();
    return ()=>{cancelOrbit();remove();if(v.isDestroyed())return;v.camera.lookAtTransform(Matrix4.IDENTITY);v.camera.setView(prior);if(priorFov!==null&&"fov" in frustum)frustum.fov=priorFov;v.scene.screenSpaceCameraController.enableInputs=true;};
  },[props.follow,props.selected,ready]);
  useEffect(() => {
    const v = viewerRef.current;
    if (!v || !ready) return;
    const night=props.follow?props.followStyle==='night':props.night;
    v.imageryLayers.get(0).show = night;
    const satellite=props.follow&&props.followStyle==='satellite';
    v.imageryLayers.get(1).show = !night&&!satellite;
    v.imageryLayers.get(2).show = satellite;
    v.scene.skyAtmosphere!.show=props.follow;
    v.scene.globe.showGroundAtmosphere=props.follow;
    v.scene.backgroundColor=Color.fromCssColorString(props.follow&&!night?'#9ebdcb':'#08141e');
    v.clock.currentTime = JulianDate.fromIso8601(
      night ? "2026-11-19T16:00:00Z" : "2026-11-19T04:00:00Z",
    );
  }, [props.night, props.follow, props.followStyle, ready]);
  useEffect(()=>{
    const v=viewerRef.current;if(!v||!ready||!props.follow||props.followStyle==='night')return;
    return addFollowEnvironment(v,props.region.lat,props.region.lon,()=>latest.current.onError('Sky backdrop unavailable; using the atmosphere.'));
  },[props.follow,props.followStyle,props.region,ready]);
  useEffect(() => {
    const v = viewerRef.current;
    if (!v || !ready) return;
    v.entities.values.forEach((e) => {
      if (
        !layer.current?.entities.has(e.id) &&
        e.id !== "selected-display-segment" && e.id !== "observer-pin" && e.id !== "regional-airport"
      )
        e.show = props.geometry&&!props.follow;
    });
  }, [props.geometry, props.airport, props.follow, ready]);
  useEffect(()=>{
    const v=viewerRef.current,airport=props.region.airport;
    if(!v||!ready||!airport||props.follow)return;
    const color=Color.fromCssColorString('#c5f68c');
    const marker=v.entities.add({id:'regional-airport',position:Cartesian3.fromDegrees(airport.lon,airport.lat,2),
      point:{pixelSize:12,color,outlineColor:Color.BLACK,outlineWidth:2,disableDepthTestDistance:Number.POSITIVE_INFINITY},
      label:{text:props.windOverview ? (airport.iata ?? airport.icao ?? '') : [airport.name,airportCodes(airport)].filter(Boolean).join('\n'),font:'bold 13px sans-serif',fillColor:color,
        showBackground:true,backgroundColor:new Color(.05,.10,.14,.9),verticalOrigin:VerticalOrigin.BOTTOM,
        pixelOffset:new Cartesian2(0,-11),disableDepthTestDistance:Number.POSITIVE_INFINITY}});
    return ()=>{if(!v.isDestroyed())v.entities.remove(marker)};
  },[props.region.airport,props.windOverview,props.follow,ready]);
  useEffect(()=>{
    const v=viewerRef.current;if(!v||!ready)return;
    v.entities.removeById('observer-pin');
    if(props.observer)v.entities.add({id:'observer-pin',position:Cartesian3.fromDegrees(props.observer.lon,props.observer.lat,2),
      point:{pixelSize:13,color:Color.CYAN,outlineColor:Color.BLACK,outlineWidth:2,disableDepthTestDistance:Number.POSITIVE_INFINITY},
      label:{text:'Your pin',font:'14px sans-serif',fillColor:Color.CYAN,style:LabelStyle.FILL_AND_OUTLINE,outlineWidth:3,pixelOffset:new Cartesian2(0,-24),disableDepthTestDistance:Number.POSITIVE_INFINITY}});
  },[props.observer,ready]);
  useEffect(() => {
    const v = viewerRef.current;
    if (!v || !ready) return;
    v.trackedEntity = undefined;
    if(props.view==='sky'||props.follow)return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    v.camera.flyTo({
      destination: props.view === "3d"
        ? Cartesian3.fromDegrees(props.region.lon, props.region.lat - 0.28 * props.region.radius/46.3, 43000 * props.region.radius/46.3)
        : regionalExtent,
      orientation: {
        heading: 0,
        pitch: props.view === "3d" ? CMath.toRadians(-48) : -Math.PI / 2,
        roll: 0,
      },
      duration: reduced ? 0 : 1.1,
    });
  }, [props.view, props.region, ready]);
  useEffect(() => {
    const v = viewerRef.current;
    if (!v || !ready) return;
    const { kind, id } = props.action;
    if (kind === "wind-overview") return;
    v.trackedEntity = undefined;
    if (kind === "locate") {
      const aircraft = layer.current;
      const track = aircraft?.tracks.get(id);
      if (aircraft && track && props.selected === id && !props.follow) {
        locateMapPoint(v, aircraft.position(track));
      }
      return;
    }
    const duration = matchMedia("(prefers-reduced-motion: reduce)").matches
      ? 0
      : 0.8;
    if (kind === "in") {
      v.camera.zoomIn(v.camera.positionCartographic.height * 0.35);
      return;
    }
    if (kind === "out") {
      v.camera.zoomOut(v.camera.positionCartographic.height * 0.5);
      return;
    }
    if (kind === "north") {
      v.camera.setView({
        orientation: { heading: 0, pitch: v.camera.pitch, roll: 0 },
      });
      return;
    }
    if(kind==='place'){
      v.camera.flyTo({destination:Rectangle.fromDegrees(103.59,1.15,104.11,1.48),orientation:{heading:0,pitch:-Math.PI/2,roll:0},duration});return;
    }
    if(kind==='pin'&&props.observer){
      v.camera.flyTo({destination:Cartesian3.fromDegrees(props.observer.lon,props.observer.lat,15000),orientation:{heading:0,pitch:-Math.PI/2,roll:0},duration});return;
    }
    if(kind==='airport'&&props.region.airport){
      const {lon,lat}=props.region.airport;
      v.camera.flyTo({destination:Cartesian3.fromDegrees(lon,lat,18000),orientation:{heading:0,pitch:-Math.PI/2,roll:0},duration});return;
    }
    if (kind === "runway") {
      const f = props.airport?.runways.features.find(
        (r) => r.properties.name === id,
      );
      if (f) {
        const a = f.geometry.coordinates[0];
        v.camera.flyTo({
          destination: Cartesian3.fromDegrees(a[0] - 0.025, a[1] - 0.04, 3500),
          orientation: {
            heading: CMath.toRadians(f.properties.bearing),
            pitch: CMath.toRadians(-35),
            roll: 0,
          },
          duration,
        });
      }
      return;
    }
    v.camera.flyTo({
      destination: regionalExtent,
      orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 },
      duration,
    });
  }, [props.action, ready]);
  useEffect(() => {
    const viewer=viewerRef.current;
    if(!ready||!viewer||!props.windOverview||props.action.kind!=='wind-overview'||props.view!=='overhead'||props.follow)return;
    const fit=(duration:number)=>{
      if(viewer.isDestroyed())return;
      viewer.resize();
      if(!(viewer.camera.frustum instanceof PerspectiveFrustum))return;
      const cameraView=fitMapCamera(nationwideWindRims,usableMapViewport(viewer.scene.canvas),viewer.camera.frustum);
      if(cameraView){
        viewer.trackedEntity=undefined;
        viewer.camera.flyTo({...cameraView,duration});
      }
    };
    fit(reducedMotion?0:.8);
    let frame=0;
    const resize=()=>{
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(()=>fit(0));
    };
    window.addEventListener('resize',resize);
    return ()=>{
      cancelAnimationFrame(frame);
      window.removeEventListener('resize',resize);
    };
  },[ready,props.action,props.windOverview,props.view,props.follow,reducedMotion]);
  useEffect(()=>{
    const v=viewerRef.current;if(!v||!ready)return;
    const sky=props.view==='sky'&&!!props.observer;
    v.scene.screenSpaceCameraController.enableInputs=!sky&&!props.follow;
    v.scene.screenSpaceCameraController.enableCollisionDetection=!sky;
    v.scene.screenSpaceCameraController.minimumZoomDistance=sky?2:200;
    if(sky&&props.observer){
      v.camera.cancelFlight();v.trackedEntity=undefined;
      v.camera.setView({destination:Cartesian3.fromDegrees(props.observer.lon,props.observer.lat,props.observer.height),
        orientation:{heading:CMath.toRadians(props.skyAim.heading),pitch:CMath.toRadians(props.skyAim.pitch),roll:0}});
    }
  },[props.view,props.observer,props.skyAim,props.follow,ready]);
  useEffect(() => {
    const entities = journeyLayer.current?.entities;
    if (ready && entities) drawJourney(entities, journeyPoints ?? []);
  }, [ready, journeyPoints]);
  useEffect(() => {
    const entities = journeyLayer.current?.entities;
    if (ready && entities) markJourneyPoint(entities, selectedJourneyPoint);
  }, [ready, journeyPoints, selectedJourneyPoint]);
  useEffect(() => {
    const v = viewerRef.current;
    if (ready && v) {
      v.scene.screenSpaceCameraController.maximumZoomDistance = hasJourneyPoints || props.windOverview ? Number.POSITIVE_INFINITY : regionalZoomLimit;
    }
  }, [ready, hasJourneyPoints, props.windOverview]);
  useEffect(() => {
    const v = viewerRef.current;
    const request = props.journeyFitRequest ?? 0;
    if (!ready || !v || !hasJourneyPoints || props.follow || props.view === "sky" || request <= appliedJourneyFit.current) return;
    if (!(v.camera.frustum instanceof PerspectiveFrustum)) return;
    const cameraView = fitJourneyCamera(latest.current.journey?.points ?? [], usableMapViewport(v.scene.canvas), v.camera.frustum);
    if (!cameraView) return;
    appliedJourneyFit.current = request;
    v.trackedEntity = undefined;
    let flying = true;
    const finish = () => { flying = false; };
    v.camera.flyTo({
      ...cameraView,
      duration: reducedMotion ? 0 : 0.8,
      complete: finish,
      cancel: finish,
    });
    return () => {
      if (flying && !v.isDestroyed()) v.camera.cancelFlight();
    };
  }, [ready, props.journey?.id, hasJourneyPoints, props.journeyFitRequest, props.follow, props.view, reducedMotion]);
  useEffect(() => {
    const v = viewerRef.current;
    if (ready && v && selectedJourneyPoint && !props.follow && props.view !== "sky") {
      v.trackedEntity = undefined;
      locateMapPoint(v, journeyPosition(selectedJourneyPoint));
    }
  }, [ready, props.journey?.id, selectedJourneyPoint?.time, props.journeyLocateRequest, props.follow, props.view]);
  const viewer=viewerRef.current;
  return <>
    <div
      className={`map-canvas ${props.placing?'placing-pin':''}`}
      ref={container}
      aria-label={`${props.region.name} geographic flight map`}
      role="region"
      onPointerDownCapture={startOrbit}
      onPointerMoveCapture={moveOrbit}
      onPointerUpCapture={endOrbit}
      onPointerCancelCapture={endOrbit}
      onLostPointerCapture={endOrbit}
    />
    {ready&&viewer&&props.windFields.map(field=><WindOverlay key={field.region??'singapore'} viewer={viewer}
      field={field} reducedMotion={reducedMotion} radarVisible={props.radarFrame!==null}/>)}
  </>;
}
