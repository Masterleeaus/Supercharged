import {useEffect,useState,useRef} from 'react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Card} from '@/components/ui/card';
import {attendanceScope,authorize,readHistory,sendClock,type Scope,type History,type Session} from '@/lib/attendance-client';
import {initialAttendancePeriod,attendancePeriod} from '@/lib/attendance-period';
import AttendanceClock from '@/components/attendance/AttendanceClock';
import AttendanceHistory from '@/components/attendance/AttendanceHistory';
import AttendancePeriod from '@/components/attendance/AttendancePeriod';
import AttendanceReview from '@/components/attendance/AttendanceReview';
import AttendanceExport from '@/components/attendance/AttendanceExport';
function Workspace({scope}:{scope:Scope}){
 const initial=initialAttendancePeriod(),[from,setFrom]=useState(initial.from),[to,setTo]=useState(initial.to),[target,setTarget]=useState(''),[staff,setStaff]=useState<string|null>(null);
 const [self,setSelf]=useState<History|null>(null),[history,setHistory]=useState<History|null>(null),[selection,setSelection]=useState<Session|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[lost,setLost]=useState(false);
 const running=useRef(false),alive=useRef(true);
 async function reload(selected=staff){if(running.current)return;running.current=true;setBusy(true);setError('');setSelection(null);setHistory(null);setSelf(null);
  try{const period=attendancePeriod(from,to),mine=await readHistory(scope,null,period.from,period.to);
   if(!alive.current)return;setSelf(mine);
   if(selected&&mine.canManage){const data=await readHistory(scope,selected,period.from,period.to);if(alive.current)setHistory(data);}
   else if(alive.current)setHistory(mine);
  }catch{if(alive.current)setError('Attendance unavailable. Check the period and permissions.');}finally{running.current=false;if(alive.current)setBusy(false);}
 }
 useEffect(()=>{alive.current=true;void reload(null);const check=()=>{try{authorize(scope);}catch{setLost(true);setSelf(null);setHistory(null);setSelection(null);}};window.addEventListener('focus',check);window.addEventListener('storage',check);return()=>{alive.current=false;window.removeEventListener('focus',check);window.removeEventListener('storage',check);};},[scope.companyId,scope.actorId]);
 async function clock(){if(!self||running.current||lost)return;running.current=true;setBusy(true);setError('');
  try{const current=self.current;await sendClock(scope,null,current?'/clock-out':'/clock-in',current?{commandId:crypto.randomUUID(),sessionId:current.id,version:current.version}:{commandId:crypto.randomUUID()});}
  catch{if(alive.current)setError('Clock result uncertain. Refresh and verify before retrying.');}
  finally{running.current=false;if(alive.current){setBusy(false);setSelf(null);setHistory(null);await reload();}}
 }
 if(lost)return <p role="alert">Company or user changed. Reload attendance.</p>;
 try{authorize(scope);}catch{return <p role="alert">Company or user changed. Reload attendance.</p>;}
 return <div className="space-y-4 p-4"><h1 className="text-xl font-semibold">Staff attendance</h1><p className="text-sm text-muted-foreground">Record working time separately from cleaning visits and payroll.</p>
 {self&&<AttendanceClock current={self.current} busy={busy} action={()=>void clock()}/>}
 <Card className="space-y-3 p-4"><AttendancePeriod from={from} to={to} setFrom={setFrom} setTo={setTo} refresh={()=>void reload()} busy={busy}/>
 {self?.canManage&&<form className="flex gap-2" onSubmit={e=>{e.preventDefault();const next=target.trim();if(next){setStaff(next);void reload(next);}}}><Input aria-label="Staff account ID" placeholder="Staff account ID" value={target} onChange={e=>setTarget(e.target.value)} maxLength={255}/><Button disabled={busy||!target.trim()} type="submit">Review staff</Button><Button type="button" variant="outline" disabled={busy} onClick={()=>{setStaff(null);void reload(null);}}>My history</Button></form>}
 {busy&&<p role="status">Loading attendance…</p>}{error&&<p role="alert">{error}</p>}{history&&<><AttendanceHistory sessions={history.sessions} select={staff&&history.canManage?setSelection:undefined}/>{staff&&history.staffId===staff&&history.canManage&&<AttendanceExport key={staff+history.from+history.to} scope={scope} staff={staff} from={history.from} to={history.to}/>}</>}{staff&&selection&&<AttendanceReview key={selection.id+':'+selection.version} scope={scope} staff={staff} session={selection} close={()=>setSelection(null)} refresh={()=>void reload()}/>}</Card></div>;
}
export default function AttendancePage(){const scope=attendanceScope();if(!scope)return <p role="alert">Select an authenticated company to view attendance.</p>;return <Workspace key={scope.companyId+':'+scope.actorId} scope={scope}/>;}

