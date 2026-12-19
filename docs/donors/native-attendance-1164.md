# Staff attendance donor integration (#1164 / #929)
Pinned donor: Masterleeaus/Titan-Zero-Field-Service-Workforce @ e74cfa4523de1fc33fa7c7b867cc90accecc2923.
- apps/web/lib/operations/time-clock.ts: clock-in/out, current, history, correction, void → server/modules/business/attendance.
- packages/domain/src/payroll.ts: strict correction interval, raw elapsed → shared/attendance/interval.mjs and evidence export. Pay-type and hourly rate defaults deliberately excluded pending AU payroll review.
- apps/web/app/api/v1/time-clock/{clock-in,clock-out,current,today,[id]/correct,[id]/void}/route.ts: adapted to eight native Express endpoints; existing member actor boundary and one PostgreSQL authority.
- packages/domain/src/payroll.test.ts: date/elapsed behavior covered in native tests; original donor harness not run.
No wholesale source copy, external provider, secondary scheduler, wage calculation or automatic payroll. Candidate migration not registered; #1145 currently owns runner, schema and journal. Both server and client feature flags default off. Do not activate before candidate promotion, shared schema/inventory/registry, real restricted PostgreSQL integration and browser verification, independent review, rights and release approval. Manager staff selection currently uses exact account ID; add verified directory picker before broad rollout. Correct only closed sessions; open erroneous records may be voided with reason. Raw attendance export explicitly confirmed; no legal payroll compliance assertion. 

