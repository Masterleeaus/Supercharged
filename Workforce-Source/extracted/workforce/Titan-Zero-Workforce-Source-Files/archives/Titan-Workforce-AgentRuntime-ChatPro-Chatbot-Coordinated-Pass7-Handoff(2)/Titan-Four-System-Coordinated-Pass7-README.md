# Titan Four-System Coordinated Upgrade — Pass 7

PLAN_ID: `6bb234ac-d390-4a3f-8be2-666f5dec8a81`

## Pass 7 — Trigger Authority Migration

Business trigger authority is migrated from the legacy Agents runtime to **Titan Signal → Titan AI Workforce**. Legacy schedule, webhook and delayed-job triggers emit `titan.agent-trigger/1`; they no longer start business workflows directly. Workforce owns the due-scan cadence and authoritative task creation. A legacy workflow may run only as a subordinate interaction recipe after a Workforce task exists. Channel-message handling remains lightweight where conversational-only, while consequential steps remain governed by the Pass 6 proposal boundary.

## Artifacts
- `Titan-AI-Workforce-v0.27.0-alpha.27-Coordinated-Pass7-Trigger-Authority-Migration-Cumulative.zip` — SHA-256 `7c2b9057b365803259f0cea1b4d0e1fbaab471ee3d04c82e250a0fa0507ee036`
- `Titan-Agents-v1.8-Coordinated-Pass7-Trigger-Authority-Migration-Cumulative.zip` — SHA-256 `33445a8788c0cd7d7a7041c1ffc863b0e8332d45001aa1709931f6a9b30f1eb4`
- `Titan-AI-Chat-Pro-v4.4-Coordinated-Pass7-Trigger-Authority-Migration-Awareness-Cumulative.zip` — SHA-256 `f9ba325c29d4915d3b9acde209cf9b3c111d6ea5457ecbed81a1fb312a87f90f`
- `Chatbot-v6.14.0-Coordinated-Pass7-Trigger-Authority-Migration-Delta.zip` — SHA-256 `b6643fe4e0fa64c7445ffdfcdbb404d451280d22fd6d6b28af7fb4a03ead0e23`
- `Chatbot-v6.14.0-Coordinated-Pass1-7-Catchup-Cumulative-Delta.zip` — SHA-256 `d48ca06bd5e9e1948f13bbb06662379c50a8088c7720808cdfb07b2ea2920e59`

## Verification

- Workforce architecture: 27/27 PASS
- Agents core: 7/7 verifier suites PASS
- Agents outer bundle: 7/7 verifier suites PASS
- AI Chat Pro core: 7/7 verifier suites PASS
- AI Chat Pro outer bundle: 7/7 verifier suites PASS
- Chatbot: 9/9 verifier suites PASS
- Nested ZIP CRC/path safety: 29/29 PASS
- Non-core add-ons byte-preserved: 27/27 PASS
- PHP lint: 1012/1012 PASS
- JSON parse: 101/101 PASS (UTF-8 BOM accepted where present)
- JavaScript syntax: 5/5 PASS
- Shared `titan.agent-runtime/1` schema SHA-256: `94c0caab21826e2c63acb7171f7efba7e21cf21498e5729b5dab7f4deffa23eb`
- Chatbot Pass 7 final tree SHA-256: `b1744b6c6483c2b69d15bec165f9445d1056f123add5cd18f382506f99473459`

## Next

Pass 8 — Governed Runtime Tool Proposal Pipeline.
