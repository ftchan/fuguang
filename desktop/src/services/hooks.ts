import { useEffect, useState } from 'react';
import { useDataVersion } from './data';
export function useQuery<T>(load:()=>Promise<T>,deps:unknown[]=[],initial?:{data:T;version:number}){
 const version=useDataVersion(s=>s.version),scope=JSON.stringify(deps);
 // A prepared result can seed a newly mounted view, never another scope or data revision.
 const [state,setState]=useState<{scope:string;data?:T;error?:string;loading:boolean;seedVersion?:number}>(() =>
   initial?.version===version ? {scope,data:initial.data,loading:false,seedVersion:version} : {scope,loading:true}
 );
 useEffect(()=>{
  if(state.scope===scope && state.seedVersion===version)return;
  let active=true;
  setState(s=>s.scope===scope?{...s,loading:true,error:undefined}:{scope,loading:true});
  load().then(data=>{if(active)setState({scope,data,loading:false});},e=>{if(active)setState({scope,error:String(e),loading:false});});
  return()=>{active=false;};
 },[version,scope]);
 // A new document must never render the previous document's body while it loads.
 return state.scope===scope?state:{scope,loading:true};
}
