# Integration architecture assessment register — A2

Date: 2026-12-16 (Melbourne). GitHub CAPABILITY_REGISTRY.json remains authoritative for claims and issue ownership. This register records dispositions, not claims or executable manifests. Integration- title prefix is the owner-selected identification convention. Readiness means isolated preparation only unless existing MVP work explicitly permits more; #473 GO gates optional activation. No production changes by A2. Native exception rationale: Fabric catalogue bootstrap; no verified applicable release. Licence clearance required before donor code copying; independently authored behavioural fixtures only. Keep superseded assessments.

## Sources

- M84: Titan-Zero-CANONICAL-MERGE84-OWNER-DIRECTED-2026-09-21.zip, /Google Drive/100GB Storage/Library Codebase Backups - 2026-11-03, Drive file 1vblpl4Epl7kAcgf5QV8VzzqxgxYUSrR0, SHA256 b0c73340c827556be1c487fbbe919593a80b693da38fff45436b408525c90ac7.
- IR: TZ-INTERFACE-RUNTIME-CUMULATIVE-SUBGOAL-FINAL.zip, same folder, Drive file 1nrNYryYzfxg9oVdUxqa-J1jjOsQ2h9lG, SHA256 decf28b36bd64478a824a4ef4371d356756e8a9b0e7ecff3b8a123f3a60e63ca.
- BO20: Titan-Business-Ops-Pass20-TITAN-ZERO-MIGRATION-STAGED-CUMULATIVE.zip, same folder, Drive file 1pzVfGBIlYcWRxqfkaSMbq4E_vBbGki4O, SHA256 d26c1188b2a808b4fed746f93a1c9d92d634ed071b63790620995ae3843b200c.
- Conflict-evaluation alternative: titan-business-ops-monica-historical-preservation.zip, A1 registry source reference; A2 tested IR original JS, not preservation archive TS object.

## Assessed proposals (stable capability ID is proposal identifier)

| Capability | Source | Decision / existing equivalent | Issue | Dependencies / readiness |
|---|---|---|---|---|
| offline.conflict-retry-policy | M84 | Native retry disposition, not journal writer | #867 | #794/#352; prep PR #872 open |
| customer.rebooking.opportunity | M84 | Native eligibility reference, reuse #720 retention | #868 | #336/#801; prep PR #874 open |
| commercial.lead-opportunity.lifecycle | M84 | Evidence mapping to #779, no state authority | #869 | #772/#781; prep ready |
| commercial.call-lead.qualification | M84 | Native clarification, no fixed confidence or caller identity | #870 | #330/#475/#736; prep PR #873 open |
| workforce.dispatch.recommendation | M84 | Native strict eligibility/ranking, no scheduler | #871 | #706/#629/#630/#631; prep PR #875 open |
| commercial.invoice-payment.evidence | M84 | Native stronger existing invoice ledger + #734; mounted acceptance only | #684 | MVP #473, staging access required |
| workforce.recovery-fencing | M84 | Reject competing guard: existing CAS/uncertainty/terminal recovery | #710 existing owner | no new work without proven gap |
| workforce.assignment.skill-capacity | IR | Consolidate under dispatch, no second ranking engine | #871 | existing claim #875 unchanged; residual gap review |
| workforce.schedule.conflict-evaluation | IR + preservation alternative | Consolidate interval/travel evidence under dispatch | #871 | #706; existing claim unchanged |
| commercial.money.exact-calculation | IR | bounded multiline BigInt reference, keep native single-price and PHP pilot | #876 | #792/#859; prep ready |
| commercial.invoice.correction | IR | immutable correction proposals, no refund/writer | #877 | #723/#684/#356; prep ready |
| commercial.payment.monitoring | IR | same package; receipt dedupe and exceptions, no reminder duplication | #877 | #613/#336; prep ready |
| commercial.job.cost-variance | BO20 | independent read projection; no competing ledger or hardcoded business rates | #878 | #792/#859/#797; prep ready |

| workforce.schedule.recurrence | IR | Native local-calendar resolver reuse; explicit short-month/DST, exception and occurrence identity | #881 | #706/#630/#613; prep ready |
| customer.care.triage | IR | Grounded proposal and safety/human escalation, reuse native inbox/send gate | #882 | #801/#337/#336; prep ready |
| customer.review.eligibility | IR | Same package; neutral eligibility, reject sentiment-based gating and in-memory delivery proof | #882 | #801/#720/#336; prep ready |
| workforce.skill.evidence | IR | Scoped competency evidence projection; reject heuristic proof/authority | #883 | #631/#724/#871; prep ready |

| events.feed.causal-projection | IR + preservation alternative | Scoped projection, reuse #196 committed events | #892 | preparation only |
| events.feed.presentation-dedup | IR + preservation alternative | Preserve distinct decisions and immutable payload conflicts | #892 | preparation only |
| events.feed.human-decision-routing | IR + preservation alternative | Native review inbox/approval source, no new authority | #892 | #474/#489; preparation only |
| offline.assignment.restart | M84 + preservation alternative | Canonical assignment receipt reconciliation only | #893 | #794/#867; preparation only |
| offline.restart.evidence | M84 + preservation alternative | Strict checkpoint, CAS proposal, no inferred completion | #893 | #794; preparation only |
| offline.tab-lease | M84 | Reject process-local lease; actual cross-tab fencing under parent | #794 | no separate issue |
| offline.causal-state-reconciliation | M84 + mobile alternative | Strict scoped draft-only merge, not canonical mutation | #894 | #794/#352; preparation only |

| offline.data.scoped-packs | Mobile Go nested | Server-authorized pack manifests, strict quota and expiry | #898 | #794; preparation only |
| offline.device.capability-status | Mobile Go nested | Permission-safe scoped lifecycle, no implicit capture | #899 | #794/#790; preparation only |
| offline.device.readiness | Mobile Go nested | Independent degraded diagnostics, no cross-tenant counts | #899 | #794; preparation only |
| interface.pwa.install-lifecycle | Mobile pass94 | Single-use prompt lifecycle, existing shell | #900 | #790; preparation only |

| events.notification.role-reminder-policy | Mobile pass94 | Scoped opt-in reminder and pending preservation, no transport | #910 | #794/#613/#336; prep only |
| events.notification.delivery-replay | IR + preservation alternative | Acceptance tests against canonical outbox, not new delivery store | #911 | #196/#337; prep only |
| interface.field.workflow-guide | FieldFlow reference | Typed read-only guidance from canonical permissions and job state | #912 | #796/#794; prep only |
| interface.customer.search-select | FieldFlow reference | Minimal scoped contextual selection; reuse canonical CRM | #912 | #614/#791; prep only |

| intelligence.assurance.evidence-weighting | Assurance v2.3.3 | Strict advisory evidence projection; no confidence authority | #920 | #738/#735; prep only |
| intelligence.assurance.calibration-drift | Assurance v2.3.3 | Verified distinct outcome drift; no policy mutation | #920 | #737/#738; prep only |
| intelligence.assurance.panel-diversity | Assurance v2.3.3 | Descriptive verified lineage counts, not independence proof | #920 | #738/#860; prep only |
| events.monitoring.anomaly-rules | Signal v0.20.0-rc.8.4 | Scoped complete-window anomaly evidence, existing watches | #921 | #738/#196/#858; prep only |
| events.monitoring.attention-score | Signal v0.20.0-rc.8.4 | Severity-preserving attention projection, unknown not zero | #921 | #724/#738; prep only |
| intelligence.learning.outcome-evaluation | Wisdom v0.3.2 | Verified outcome evidence and dedupe; reuse Step25 learning | #922 | #738/#737; prep only |
| intelligence.risk.multidimensional-assessment | Risk v1.0.0-rc.4 | Existing PHP pilot; preserve canonical authorization | #859 | prior original smoke/benchmark; runtime prerequisites |

## Evidence and concerns

- M84 original rebooking 11, lead lifecycle 13, invoice payment 14 tests passed; original call qualification file passed. Additional offline 18 assertions; original dispatch test closure not run. See linked issues for exact paths and limitations.
- IR reviewed exact-money, invoice-corrections, payment-monitoring, worker-skill-role-site-match, worker-availability-capacity-state, workforce-scheduling-conflict-evaluator originals. Six original Node test files: 44/44 pass (finance 30; scheduling 14). Duplicate payment receipt counted twice; unbounded 26-digit total and unlisted pricing provenance accepted. Missing company proof, numeric coercion, duplicate map overwrite not acceptable. Original passing tests are not host acceptance.
- BO20 job-ledger.ts and dovetails.ts compiled strict with existing tsc, no new dependencies. Targeted Node probes: flat-rate actual 0 despite labour/transport, NaN, whole receipt marked excess instead of split, duplicate change order double counted. Original Vitest suite not executed. Separate billed rates from costs, never infer missing actuals.
- #473 remains open; all optional production integration blocked pending GO. No historical licence cleared. Fabric #865 candidate unreleased. Existing PRs require independent exact-head CI/review; no merges claimed.
- Registry coordination commits 55c21d668534e4486528446b810718b13c12b66c, 2396dddd5626c2fcc23b9b2db362f23d31f3647f, 7a567af3fece93e30000c5c0e0a37aa0edcefefb. Preserve all existing claims.

- Pass recurrence/care/skills: original four customer-care triage, grounded-response, review-eligibility, skill-proof Node tests total 43/43 passed. Recurrence re-export resolves to investigation-installation-handover.mjs. Four targeted probes: DST uses fixed UTC duration, Jan 31 rolls to March 3, sequence 9999 accepted despite max 2, invalid timezone/NaN accepted. Existing schedule-slots.ts stronger. Skill proof accepted foreign-company child VERIFIED with zero evidence. Grounded response missing expected IDs/forged flags and selective review eligibility unsafe by source inspection. No original dedicated recurrence behavioral test run. Registry CAS 11b48e5faabd717cf289ed1bb603344c7ecaf621. No new implementation claims by A2.

- Offline/feed pass: IR original feed causality, deduplication and human decision routing test files 3/3 passed (top-level assertions; not 3 individual assertions). Four adversarial probes reproduced nested foreign company acceptance, missing-time collapse, changed event body collapse and arbitrary external navigation. M84 checkpoint guard probes reproduced double claim of same snapshot, missing context, schema-less checkpoint and completion without receipt. Historical offline-native-pass05 suite not run (generated build required). M84 local-intelligence source executed unchanged as ESM JS with boundary; foreign dominating state accepted, numeric strings and unsafe integer accepted, NaN compared equal. No original full vector-clock suite run. Existing offline sync-client treats HTTP ok as synced and generic error as failed; command-outbox requeues failed. Mounting unverified; #794 must reconcile before activation. #867 closed after #872 merge; no production activation. Registry CAS f03c4a00713ce7a7a94251bf427922c916bef06f. No app edits by A2.

- Mobile assessment: Titan-Mobile-Apps-Five-FULL-MOBILE-SUITE-CUMULATIVES-2026-09-04.zip outer SHA256 e1910f06f3f0fbcb25b6275006bdb3ff88684d14b7464781e73e4d8146e1d9d0 (Drive file 1XGvvwiXYp1GaArHDvlZ35x3vULdnwpM7); nested Titan-Go-FULL-MOBILE-SUITE-CUMULATIVE-2026-09-04.zip SHA256 ecba6e610c8bee36ec12185295cde5930e51fe68fa3c652ec6ec54df4933d3a4. Reviewed actual offline-packs.js, readiness.js and device-capabilities.js. Synthetic Node VM probes reproduced foreign-company cache admission, force quota bypass + expired pinned pack ready, and DB failure rejecting readiness. Pass94 titan-zero-mobile-apps-1.8.99-install-ready-pass94.zip SHA256 a7f9160a5105ec79ca4810e5ea33dc4d152e41c2ac6997c2c0c6abf9ff37c654 (Drive file 1ywHfb0BgyoxeY_J-y6MQVygOt1Dhn-Vz), actual install.js once-only prompt probe passed. These are synthetic tests, not real device tests or an original suite. No rights clearance or verified Fabric release. Registry CAS f3f7a5f32e152695c67d9df77ec3ca81de16faa6. FieldFlow guide and mobile reminders source reviewed; deferred for permission/notification owner comparison. No app edits by A2.

- Notification/field pass: actual Pass94 reminders.js synthetic Node VM reproduced foreign-company admission, marking two unsent alerts shown in a five-item burst, and different-company same-ID suppression on same pathname. IR actual delivery guard and company-context extracted and imported unchanged; delimiter ambiguity collision and missing recipient/body binding reproduced. Original delivery suite not run (storage closure not exercised). Native inbox SQL outbox has lease/idempotency/receipt contracts; uncertain-effect handling must be verified against actual transport, not assumed defective. FieldFlow archive SHA256 f9f196a8aa37afdcc1824079305bfa37f06057aa511ce20cc9168da69f13514c, Drive file 1O3y-oZ2yxllYica5Zs3HLpe2CFsLxHHI: full guide/selector source read; default dispatcher role, unscoped customer options and disabled-create bypass by inspection; no UI test run, reference only. Registry CAS a91acde631c0cf0a2de3ea34c89c99b29039d5ae. No app changes by A2.

- Intelligence pass: Assurance SHA256 104b828ffefa9fd560c0b10c25a3bc238690811db82759e4bd13b08bcc5d05af (file_0000000058248209a538c309708e9de4); Signal 3d3fa53a94186340babf116222bff1725ef5e95a9c362dfef80090091cfc4a4a (file_00000000006881fa9fc1c2a044086ebf); Wisdom 4abe56611b4418be43f0d3655a23494d3ca610ae872b10467fbe1c7832eda3d7 (file_000000007f8c81faaf9d8a7747374cd2). All archive hashes recomputed. Actual selected PHP classes inspected, no dependencies installed. PHP 8.4.24 original EvidenceWeightingServiceV2Test and MiscalibrationDetectorV2Test passed with explicitly preloaded reviewed classes (bootstrap uses ModelCouncil prefix); Wisdom ContinuousIntelligencePass14OutcomeLearningContractTest passed. Signal PHPUnit original test inspected, not run. Eight direct probes demonstrated NAN→100 evidence score, duplicate rejection sample drift, provider/family label diversity 100, missing volume→critical collapse, empty metrics→low, critical count1→low, unverified Wisdom measurement EFFECTIVE, duplicate measurement count2. Diversity score is not proof of independence; no causal attribution inferred. Host Step23/25/29/30, native policy and metrics inspected. Risk scorer remains #859 pilot, previous smoke/benchmark evidence not rerun. DefaultRiskCircuitPolicy source read but closure/host state and tests not fully assessed; circuit and adaptive validity deferred. Registry CAS 3c5c3122c35480d2492efcd2a6326563684da50d. No app edits; licence not cleared, Fabric not verified, #473 GO pending.
