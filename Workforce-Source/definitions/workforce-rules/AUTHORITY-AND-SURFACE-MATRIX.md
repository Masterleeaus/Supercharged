# Canonical Authority & Surface Matrix

| Layer / Role | Scope | Can mutate company business state? | Cross-company? | Can grant Titan God Mode? |
|---|---|---:|---:|---:|
| Titan God Mode | Global builder control plane | Only through governed scoped mechanisms | Yes, explicitly scoped/audited | No — singular identity |
| Platform Admin / Support | Platform operations | Bounded, policy-dependent | Bounded support only | No |
| Client Business Owner | One `company_id` | Yes, within company policy | No | No |
| Client Admin / Manager | One `company_id` | Delegated | No | No |
| Human Worker | One `company_id` | Role/capability scoped | No | No |
| Customer | Customer-specific projection | Very limited/approved flows | No | No |
| AI Workforce Manager | One `company_id` | Proposal/command only within gates | No | No |
| AI Specialist / Action Worker | One `company_id` | Capability + autonomy scoped | No | No |
| Integration/Service Identity | Explicit integration scope | Contract-scoped | Never implicitly | No |

## Canonical surfaces

| Surface | Primary actor |
|---|---|
| Titan Hub | Customer |
| Titan Zero | Client owner / authorised management |
| Titan Go | Human worker |
| Titan Workforce | AI crew / workforce supervisors |
| Titan God Mode | Platform builder only |
| Browser Runtime | Contextual adapter; not an authority |
| WhatsApp/Channels | Contextual adapter; not an authority |
| Shopify/Commerce adapters | Integration adapter; not an authority |
