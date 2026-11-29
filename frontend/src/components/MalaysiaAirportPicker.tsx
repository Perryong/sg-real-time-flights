import {useLayoutEffect,useRef,useState} from 'react';
import {Search,X} from 'lucide-react';
import {airportCodes,malaysiaAirports,malaysiaRegion,type MalaysiaRegionId} from '../data/regions';

export const malaysiaAirportPickerId='malaysia-airport-picker';
const airports=[...malaysiaAirports].sort((a,b)=>a.name.localeCompare(b.name));
const aliases:Readonly<Record<string,string>>={wbke:'Terupid',wbku:'WMKU',wmaj:'Jenderata',wmkk:'KLIA'};
const normalize=(value:string)=>value.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');

export default function MalaysiaAirportPicker({active,onSelect,onDismiss}:{active:MalaysiaRegionId;onSelect:(region:MalaysiaRegionId)=>void;onDismiss:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 const field=useRef<HTMLInputElement>(null);
 const [query,setQuery]=useState('');
 const search=normalize(query);
 const matches=airports.filter(airport=>[airport.name,airport.iata,airport.icao,aliases[airport.id]].some(value=>value&&normalize(value).includes(search)));

 useLayoutEffect(()=>{
  const element=dialog.current!;
  element.showModal();
  field.current?.focus();
  return ()=>{if(element.open)element.close()};
 },[]);

 return <dialog id={malaysiaAirportPickerId} className="airport-picker panel" ref={dialog} aria-labelledby="airport-picker-title"
  onCancel={event=>{event.preventDefault();onDismiss()}}
  onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();onDismiss()}}}>
  <header className="airport-picker-heading">
   <h2 id="airport-picker-title">Malaysia airports</h2>
   <button className="outlook-close" type="button" aria-label="Close Malaysia airport picker" onClick={onDismiss}><X size={19}/></button>
  </header>
  <form role="search" aria-label="Malaysia airports" onSubmit={event=>{
   event.preventDefault();
   if(search&&matches[0])onSelect(malaysiaRegion(matches[0]));
  }}>
   <label className="panel-search">
    <Search size={15} aria-hidden="true"/>
    <input type="search" ref={field} value={query} onChange={event=>setQuery(event.target.value)} aria-label="Find Malaysia airport" placeholder="Search by airport name or code"/>
   </label>
  </form>
  {matches.length?<ul className="airport-picker-results">
   {matches.map(airport=>{
    const id=malaysiaRegion(airport);
    return <li key={id}><button type="button" aria-pressed={id===active} onClick={()=>onSelect(id)}>
     <span>{airport.name}</span><small>{airportCodes(airport)}</small>
    </button></li>;
   })}
  </ul>:<p className="airport-picker-empty" role="status">No matching airports.</p>}
 </dialog>;
}
