import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";
import { AuthStorage } from "@/lib/auth-storage";
import { checkedWorkspaceAuthorization, workspaceActorId } from "@/lib/workspace-company-request";
import { scopedRows, canRemoveCustomer } from "@/lib/customer-directory";
import { servicesPath, type Service } from "@/lib/business-service-form";
import { bookingBase, calendarRows, type Calendar } from "@/lib/business-booking-form";

type Companies = {activeCompanyId:string|null;companies:{id:string;role:string|null}[]};

function SetupStatus({companyId,actorId}:{companyId:string;actorId:string}){
  const [scopeLost,setScopeLost]=useState(false);
  const scope={expectedCompanyId:companyId,expectedActorId:actorId};
  function checkScope(){checkedWorkspaceAuthorization(AuthStorage.getAuthHeader(),companyId,actorId);}
  useEffect(()=>{
    const check=()=>{try{checkedWorkspaceAuthorization(AuthStorage.getAuthHeader(),companyId,actorId);}catch{setScopeLost(true);}};
    check();window.addEventListener("storage",check);window.addEventListener("focus",check);
    return()=>{window.removeEventListener("storage",check);window.removeEventListener("focus",check);};
  },[companyId,actorId]);
  const query=useQuery({
    queryKey:["business-setup-entry",companyId,actorId],enabled:!scopeLost,retry:false,staleTime:0,refetchOnMount:"always",refetchOnWindowFocus:true,
    queryFn:async()=>{
      checkScope();
      const [serviceResponse,calendarResponse]=await Promise.all([
        apiRequest("GET",servicesPath+"?includeInactive=false",undefined,scope),
        apiRequest("GET",bookingBase+"/calendars",undefined,scope),
      ]);
      const serviceBody=await serviceResponse.json() as {data:Service[]};
      const calendarBody=await calendarResponse.json() as {data:Calendar[]};
      checkScope();
      const services=scopedRows(serviceBody.data,companyId);
      if(services.some(service=>typeof service.active!=="boolean"))throw Error("Service state unavailable");
      return {serviceReady:services.some(service=>service.active),calendarReady:calendarRows(calendarBody.data).length>0};
    }
  });
  if(scopeLost)return null;
  try{checkScope();}catch{return null;}
  if(query.isError)return <Card className="space-y-2 p-4"><h2 className="font-semibold">Business setup</h2><p role="alert" className="text-sm">Your setup status could not be checked. No changes were made.</p><Button variant="outline" onClick={()=>void query.refetch()}>Retry setup check</Button></Card>;
  if(!query.isSuccess||!query.isFetchedAfterMount)return null;
  const {serviceReady,calendarReady}=query.data;
  if(serviceReady&&calendarReady)return null;
  return <Card className="space-y-3 p-4 md:p-6" data-testid="business-setup-entry">
    <div><h2 className="text-lg font-semibold">Set up your business</h2>
    <p className="text-sm text-muted-foreground">Get ready to take your first booking. You can complete setup later, and no AI provider is required.</p></div>
    <div className="grid gap-2 sm:grid-cols-2">
      <p className="rounded-md border p-3 text-sm">Services: {serviceReady?"At least one active service saved":"Add and price your first service"}</p>
      <p className="rounded-md border p-3 text-sm">Calendar: {calendarReady?"Calendar saved":"Confirm your business hours"}</p>
    </div>
    <Button asChild><Link href="/app/services">Continue business setup</Link></Button>
  </Card>;
}

export function BusinessSetupEntry(){
  const companies=useQuery({queryKey:["/api/auth/companies"],queryFn:async()=>(await apiRequest("GET","/api/auth/companies")).json() as Promise<Companies>,
    retry:false,staleTime:0,refetchOnMount:"always",refetchOnWindowFocus:true});
  if(!companies.isSuccess||!companies.isFetchedAfterMount)return null;
  const active=companies.data.companies.find(company=>company.id===companies.data.activeCompanyId);
  if(!active||!canRemoveCustomer(active.role))return null;
  let actorId:string;
  try{actorId=workspaceActorId(AuthStorage.getAuthHeader(),active.id);}catch{return null;}
  return <SetupStatus key={active.id+":"+actorId} companyId={active.id} actorId={actorId}/>;
}
