// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import MalaysiaAirportPicker from './MalaysiaAirportPicker';

Object.assign(HTMLDialogElement.prototype,{
 showModal(this:HTMLDialogElement){this.open=true},
 close(this:HTMLDialogElement){this.open=false},
});
afterEach(cleanup);

it.each([
 ['Terupid', /Telupid Airport.*WBKE/, 'my-wbke'],
 ['Jenderata', /Jendarata Airport.*WMAJ/, 'my-wmaj'],
 ['Bakelalan', /Ba'kelalan Airport.*WBGQ/, 'my-wbgq'],
 ['WMKU', /Kuala Penyu Airport.*WBKU/, 'my-wbku'],
 ['klia', /Kuala Lumpur International Airport.*WMKK/, 'my-wmkk'],
 ['WBGZ', /Bario Airport.*BBN.*WBGZ/, 'my-wbgz'],
 ['Jeroco', /Jeroco Airfield/, 'my-my-0016'],
] as const)('finds an airport by %s and selects its regional view',(query,label,region)=>{
 const select=vi.fn();
 render(<MalaysiaAirportPicker active="my-wmkk" onSelect={select} onDismiss={()=>{}}/>);
 const input=screen.getByRole('searchbox',{name:'Find Malaysia airport'});
 expect(document.activeElement).toBe(input);
 fireEvent.change(input,{target:{value:query}});
 fireEvent.click(screen.getByRole('button',{name:label}));
 expect(select).toHaveBeenCalledWith(region);
});
