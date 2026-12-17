import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import express from 'express';
import { drizzle } from 'drizzle-orm/node-postgres';
import { prepareTenantPostgres } from '../../scripts/tenant-postgres-prepare.mjs';
import { createScratchDatabase, enabled, readMigration } from './support/tenancy-migration-chain.mjs';
import { registerSignedFrontDeskBookingRoute, TZFD_BOOKING_PATH, bookingConnectionAllowed } from '../../server/infrastructure/front-desk/booking-transaction.ts';
import { BOOKING_CONTRACT, BOOKING_AUDIENCE } from '../../server/infrastructure/front-desk/booking-contract.ts';
import { sign } from '../../server/infrastructure/front-desk/contract.ts';
import { createBookingService } from '../../server/modules/chatbot/bookings/booking-service.ts';
import { createDrizzleBookingStorage } from '../../server/modules/chatbot/bookings/drizzle-booking-storage.ts';

const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
const C='33333333-3333-4333-8333-333333333333',D='44444444-4444-4444-8444-444444444444',E='55555555-5555-4555-8555-555555555555';
const SITE='frontdesk-test-site',OTHER='frontdesk-other-site';
test('booking grant defaults deny and never accepts wildcards or malformed list',()=>{
 assert.equal(bookingConnectionAllowed(C,{}),false);
 assert.equal(bookingConnectionAllowed(C,{TZFD_BOOKING_CONNECTION_IDS:'*'}),false);
 assert.equal(bookingConnectionAllowed(C,{TZFD_BOOKING_CONNECTION_IDS:C+',*'}),false);
 assert.equal(bookingConnectionAllowed(C,{TZFD_BOOKING_CONNECTION_IDS:D}),false);
 assert.equal(bookingConnectionAllowed(C,{TZFD_BOOKING_CONNECTION_IDS:C+','+D}),true);
});

test('mounted signed create: nonce, scoped canonical receipt, rollback, rotation and concurrency',{skip:!enabled},async(t)=>{
 const scratch=await createScratchDatabase();
 const pool=new pg.Pool({connectionString:scratch.url,max:6});
 let server;
 try{
  await prepareTenantPostgres(scratch.url);
  await pool.query(readMigration('0030_tzfd_site_connections'));
  await pool.query("INSERT INTO companies(id,name) VALUES($1,'A'),($2,'B')",[A,B]);
  const secret=randomBytes(32).toString('hex'),otherSecret=randomBytes(32).toString('hex'),rotated=randomBytes(32).toString('hex');
  const insert=(id,co,site,key)=>pool.query("INSERT INTO tzfd_site_connections(id,company_id,site_id,secret_ciphertext,status) VALUES($1,$2,$3,$4,'active')",[id,co,site,key]);
  await insert(C,A,SITE,secret);
  await insert(D,B,OTHER,otherSecret);
  let now=Date.parse('2027-02-01T00:00:00Z');
  const service=createBookingService({storage:createDrizzleBookingStorage({db:drizzle(pool)}),enabled:true,now:()=>new Date(now)});
  const hours=Object.fromEntries(['monday','tuesday','wednesday','thursday','friday','saturday','sunday'].map(d=>[d,{enabled:true,start:'00:00',end:'23:59'}]));
  const calendar=async co=>(await service.createCalendar(co,{name:'Desk',timezone:'UTC',availability:hours,buffer_minutes:0})).id;
  const calA=await calendar(A),calB=await calendar(B);
  const catalogue=async co=>(await pool.query("INSERT INTO business_services(company_id,name,pricing_mode,rate_cents,currency,duration_minutes) VALUES($1,'Clean','fixed',12000,'AUD',60) RETURNING id",[co])).rows[0].id;
  const svcA=await catalogue(A),svcB=await catalogue(B);
  const env={CHATBOT_BOOKINGS_ENABLED:'true',TZFD_BOOKING_ENABLED:'true',TZFD_BOOKING_CONNECTION_IDS:C};
  const events=[];
  const app=express();app.use(express.json({verify:(req,res,buf)=>{req.rawBody=buf;}}));
  registerSignedFrontDeskBookingRoute(app,{db:drizzle(pool),decrypt:v=>v,env,clock:()=>now,bridgeEvent:(...args)=>events.push(args),rateLimiter:(req,res,next)=>next()});
  server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
  const url='http://127.0.0.1:'+server.address().port+TZFD_BOOKING_PATH;
  const booking={calendar_id:calA,service_id:svcA,customer_name:'Test customer',customer_email:'test@example.test',starts_at:'2027-02-02T10:00:00Z',ends_at:'2027-02-02T11:00:00Z'};
  const body={contract:BOOKING_CONTRACT,audience:BOOKING_AUDIENCE,site:SITE,idempotency_key:randomUUID(),booking};
  const nonce=()=>randomBytes(16).toString('hex');
  async function call(value=body,{key=secret,site=SITE,n=nonce(),timestamp=Math.floor(now/1000)}={}){
   const raw=JSON.stringify(value);
   const result=await fetch(url,{method:'POST',headers:{'content-type':'application/json','X-TZFD-Site':site,'X-TZFD-Contract':BOOKING_CONTRACT,'X-TZFD-Timestamp':String(timestamp),'X-TZFD-Nonce':n,'X-TZFD-Signature':sign(key,String(timestamp),n,raw)},body:raw});
   const response=await result.text(),data=JSON.parse(response);
   if(result.status===200){
    assert.equal(result.headers.get('x-tzfd-contract'),BOOKING_CONTRACT);
    assert.equal(result.headers.get('x-tzfd-nonce'),n);
    assert.equal(result.headers.get('x-tzfd-signature'),sign(key,result.headers.get('x-tzfd-timestamp'),n,response));
    assert.doesNotMatch(response,/test@example|Test customer|company_id/);
   }
   return {status:result.status,data,n};
  }
  const counts=async()=>({
   bookings:(await pool.query('SELECT count(*)::int n FROM chatbot_appointments')).rows[0].n,
   receipts:(await pool.query('SELECT count(*)::int n FROM chatbot_booking_requests')).rows[0].n,
   nonces:(await pool.query('SELECT count(*)::int n FROM tzfd_request_nonces')).rows[0].n
  });
  assert.equal((await call({...body,site:OTHER},{site:OTHER,key:otherSecret})).status,401);
  assert.equal((await call(body,{key:otherSecret})).status,401);
  assert.equal((await call(body,{timestamp:Math.floor(now/1000)-301})).status,401);
  assert.equal((await call({...body,audience:'wrong'})).status,400);
  assert.equal((await call({...body,company_id:B})).status,400);
  assert.equal((await call({...body,booking:{...booking,calendar_id:calB}})).status,404);
  assert.equal((await call({...body,booking:{...booking,service_id:svcB}})).status,404);
  assert.deepEqual(await counts(),{bookings:0,receipts:0,nonces:0});assert.equal(events.length,0);
  const first=await call();assert.equal(first.status,200);assert.equal(first.data.booking.status,'confirmed');
  assert.deepEqual(await counts(),{bookings:1,receipts:1,nonces:1});
  assert.equal(events.length,1);
  const row=(await pool.query('SELECT company_id,price_cents,currency FROM chatbot_appointments WHERE id=$1',[first.data.booking.id])).rows[0];
  assert.deepEqual(row,{company_id:A,price_cents:12000,currency:'AUD'});
  assert.equal((await call(body,{n:first.n})).status,409);
  assert.equal((await call({...body,booking:{...booking,customer_name:'Changed'}})).status,409);
  const replay=await call();assert.equal(replay.data.booking.id,first.data.booking.id);
  assert.deepEqual(await counts(),{bookings:1,receipts:1,nonces:2});assert.equal(events.length,1);

  // Force failure during the actual canonical ledger write. Booking and nonce must roll back.
  const second={...body,idempotency_key:randomUUID(),booking:{...booking,starts_at:'2027-02-02T12:00:00Z',ends_at:'2027-02-02T13:00:00Z'}};
  await pool.query("CREATE FUNCTION fail_frontdesk_receipt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'receipt failure'; END $$");
  await pool.query("CREATE TRIGGER fail_frontdesk_receipt BEFORE INSERT ON chatbot_booking_requests FOR EACH ROW EXECUTE FUNCTION fail_frontdesk_receipt()");
  const n=nonce();
  assert.equal((await call(second,{n})).status,503);
  assert.deepEqual(await counts(),{bookings:1,receipts:1,nonces:2});assert.equal(events.length,1);
  await pool.query('DROP TRIGGER fail_frontdesk_receipt ON chatbot_booking_requests');
  const parallel=await Promise.all([call(second,{n}),call(second)]);
  assert.ok(parallel.every(x=>x.status===200));
  assert.equal(parallel[0].data.booking.id,parallel[1].data.booking.id);
  assert.deepEqual(await counts(),{bookings:2,receipts:2,nonces:4});assert.equal(events.length,2);

  // Re-pair with a new credential and explicit grant: old key remains site-scoped.
  await pool.query("UPDATE tzfd_site_connections SET status='revoked' WHERE id=$1",[C]);
  assert.equal((await call()).status,401);
  await insert(E,A,SITE,rotated);
  assert.equal((await call(body,{key:rotated})).status,401);
  env.TZFD_BOOKING_CONNECTION_IDS=E;
  assert.equal((await call()).status,401);
  now=Date.parse('2027-02-03T00:00:00Z');
  const recovered=await call(body,{key:rotated});assert.equal(recovered.status,200);
  assert.equal(recovered.data.booking.id,first.data.booking.id);assert.equal(events.length,2);
  assert.equal((await counts()).bookings,2);assert.equal((await counts()).receipts,2);
  env.TZFD_BOOKING_ENABLED='false';
  assert.equal((await call(body,{key:rotated})).status,503);

  // Cross-language wire acceptance. Actual pinned PHP request mapping, HMAC,
  // stable identity and receipt validation meet the real HTTP/PG writer.
  // Only WP options and transport are substituted; no HTTPS staging claim.
  const phpSource=process.env.TZFD_BOOKING_PHP_SOURCE;
  if(!phpSource){
   assert.notEqual(process.env.TZFD_BOOKING_PHP_REQUIRED,'true','CI requires the pinned PHP source');
   t.diagnostic('PHP cross-repository wire not run: supply TZFD_BOOKING_PHP_SOURCE');
  }else{
   env.TZFD_BOOKING_ENABLED='true';
   now=Date.now();
   // Avoid dates occupied by the preceding fixed-clock scenario.
   const day=new Date(Math.max(now,Date.parse('2027-02-04T00:00:00Z'))+2*86400000).toISOString().slice(0,10);
   const fixture=fileURLToPath(new URL('./support/front-desk-php-wire.php',import.meta.url));
   let identity=randomBytes(32).toString('hex');
   const php=async(mode,key=rotated,overrides={})=>{
    const input={url,source:phpSource,site:SITE,company:A,calendar:calA,service:svcA,secret:key,identity,day,mode,...overrides};
    const result=await new Promise((resolve,reject)=>{
     const child=execFile('php',[fixture],{timeout:18000,maxBuffer:65536},(error,stdout)=>{
      if(error){reject(Error('PHP wire child failed'));return;}
      try{resolve(JSON.parse(stdout));}catch{reject(Error('Invalid PHP wire result'));}
     });
     child.stdin.end(JSON.stringify(input));
    });
    assert.equal(result.identity,identity);
    return result;
   };
   const before=await counts(),eventBefore=events.length;
   const lost=await php('lost');
   assert.equal(lost.transportStatus,200,'real canonical writer committed before the response was discarded');
   assert.deepEqual(lost.result,{status:'unconfirmed'});
   const committed=await counts();
   assert.equal(committed.bookings,before.bookings+1);
   assert.equal(committed.receipts,before.receipts+1);
   assert.equal(events.length,eventBefore+1);
   const retry=await php('ok');
   assert.equal(retry.transportStatus,200);
   assert.equal(retry.result.status,'confirmed');
   assert.equal(retry.key,lost.key);
   assert.notEqual(retry.nonce,lost.nonce);
   assert.equal(retry.result.id,lost.committedId);
   const actual=(await pool.query('SELECT company_id,price_cents,currency FROM chatbot_appointments WHERE id=$1',[retry.result.id])).rows[0];
   assert.deepEqual(actual,{company_id:A,price_cents:12000,currency:'AUD'});
   const tampered=await php('tamper');
   assert.equal(tampered.transportStatus,200);
   assert.deepEqual(tampered.result,{status:'unconfirmed'});
   assert.equal(tampered.key,lost.key);
   const foreign=await php('ok',rotated,{calendar:calB});
   assert.equal(foreign.transportStatus,404);
   assert.deepEqual(foreign.result,{status:'unconfirmed'});
   await pool.query("UPDATE tzfd_site_connections SET status='revoked' WHERE id=$1",[E]);
   const revoked=await php('ok');
   assert.equal(revoked.transportStatus,401);
   assert.deepEqual(revoked.result,{status:'unconfirmed'});
   const nextConnection=randomUUID(),nextSecret=randomBytes(32).toString('hex');
   await insert(nextConnection,A,SITE,nextSecret);
   const ungranted=await php('ok',nextSecret);
   assert.equal(ungranted.transportStatus,401);
   env.TZFD_BOOKING_CONNECTION_IDS=nextConnection;
   const rotatedReply=await php('ok',nextSecret);
   assert.equal(rotatedReply.transportStatus,200);
   assert.equal(rotatedReply.key,lost.key);
   assert.deepEqual(rotatedReply.result,retry.result);
   const stale=await php('ok',rotated);
   assert.equal(stale.transportStatus,401);
   assert.deepEqual(stale.result,{status:'unconfirmed'});
   const disconnected=await php('ok',nextSecret,{paired:false});
   assert.equal(disconnected.transportStatus,null);
   assert.deepEqual(disconnected.result,{status:'unconfirmed'});
   assert.equal((await counts()).bookings,committed.bookings);
   assert.equal((await counts()).receipts,committed.receipts);
   assert.equal(events.length,eventBefore+1);
   t.diagnostic('FRONT_DESK_PHP_WIRE_OK: actual pinned PHP connector, real HTTP/PG, lost response, retry, tamper, foreign calendar, revoke, rotation, stale key, disconnected');
  }
 }finally{
  if(server)await new Promise(resolve=>server.close(resolve));
  await pool.end();await scratch.drop();
 }
});
