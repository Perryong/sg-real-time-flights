import airportCatalogue from '../../../data/malaysia/airports.json';
import windAreaCatalogue from '../../../data/malaysia/wind-areas.json';

export interface MalaysiaAirport {
 id:string;name:string;icao:string|null;iata:string|null;lat:number;lon:number;
}
export type MalaysiaWindAreaId='my-peninsular'|'my-east';
export const malaysiaWindAreas=windAreaCatalogue as readonly (typeof windAreaCatalogue[number]&{id:MalaysiaWindAreaId})[];
export const getWindArea=(id:WeatherRegionId)=>malaysiaWindAreas.find(area=>area.id===id);

export type MalaysiaRegionId=`my-${string}`;
export type WeatherRegionId='singapore'|MalaysiaRegionId;
export type RegionId=WeatherRegionId|'tokyo';
export type RegionChoice='singapore'|'malaysia'|'tokyo';
export interface Region {
 name:string;country:string;lat:number;lon:number;radius:number;airport?:MalaysiaAirport;
}

export const regionChoices={singapore:'Singapore',malaysia:'Malaysia',tokyo:'Tokyo'} as const;
export const defaultMalaysiaRegion:MalaysiaRegionId='my-wmkk';
export const malaysiaAirports:readonly MalaysiaAirport[]=airportCatalogue;
export const malaysiaRegion=(airport:MalaysiaAirport):MalaysiaRegionId=>`my-${airport.id}`;
export const airportCodes=(airport:MalaysiaAirport)=>[airport.iata,airport.icao].filter(Boolean).join(' · ');
const regions:{singapore:Region;tokyo:Region}={
 singapore:{name:'Singapore',country:'Singapore',lat:1.3644,lon:103.9915,radius:500},
 tokyo:{name:'Tokyo',country:'Japan',lat:35.5494,lon:139.7798,radius:200},
};
const malaysiaRegions=new Map<string,Region>(malaysiaAirports.map(airport=>[
 malaysiaRegion(airport),{name:airport.name,country:'Malaysia',lat:airport.lat,lon:airport.lon,radius:200,airport},
]));

export function isRegionId(id:string|null): id is RegionId {
 return id==='singapore'||id==='tokyo'||(id!==null&&malaysiaRegions.has(id));
}

export function getRegion(id:RegionId):Region {
 if(id==='singapore'||id==='tokyo')return regions[id];
 return malaysiaRegions.get(id)??regions.singapore;
}
