# Legacy Tenant Compatibility Adapter Contract

## Objective
Permit temporary compatibility with historical identifiers without retaining dual tenancy authority.

## Input
One or more legacy identifiers may arrive only at approved boundaries:
- legacy API;
- migration;
- old extension;
- old database row;
- external adapter.

## Process
1. Receive untrusted legacy identifier.
2. Resolve mapping using trusted server-side mapping table/service.
3. Resolve or compare trusted actor company context.
4. Require exactly one canonical `company_id`.
5. Reject mismatch or ambiguity.
6. Continue the request using only `company_id`.

## Output
`company_id`

## Never output
- a second authoritative tenant key;
- an independent legacy authorization context.

## Enforcement
Compatibility adapters must not:
- perform business authorization themselves;
- issue unrestricted data queries before normalization;
- persist new business records using only legacy tenant fields;
- let request payloads override trusted company context.
