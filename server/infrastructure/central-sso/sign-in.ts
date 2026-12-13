/** Joins the verified Central callback to Central's access check, the existing local account
 * resolver and the native session gate. Mounted only by server/routes/core/central-sso-routes.ts,
 * behind CENTRAL_SSO_ENABLED.
 *
 * Two outcomes:
 * - Sign-in: Central must allow session:open for the company (Central #194), then the verified
 *   Supercharged link must resolve to one active local user. Only then is a native session issued.
 * - Link mode: a signed-in Supercharged user connected their Central identity. The verified identity
 *   is linked to that user (server-side intent only). No session is issued in this mode.
 */
import type {DeskAccount} from './account-resolver.ts';
import type {FlowComplete, FlowFailure, LinkIntent} from './oidc-flow.ts';
import type {VerifiedDeskCentralSelection} from './selection-contract.ts';
import type {AccessDecision} from './access-check.ts';
import {createDeskCentralSessionGate} from './session-gate.ts';

export type SignInResult =
 | {ok: true; mode: 'signed_in'; token: string; account: DeskAccount}
 | {ok: true; mode: 'linked'; link: LinkIntent}
 | {ok: false; reason: string; detail?: string};

export type CreateLink = (input: {issuer: string; subject: string; companyId: string; userId: string}) => Promise<boolean>;

/** Selections that passed Central's access check in this process. The resolver's authoriseCentral reads it. */
export function createAccessApprovals() {
 const approved = new WeakSet<object>();
 return {
  mark(selection: VerifiedDeskCentralSelection) { approved.add(selection); },
  has(selection: unknown): boolean { return typeof selection === 'object' && selection !== null && approved.has(selection); },
 };
}

export function createCentralSignIn({complete, resolve, issueNativeToken, checkAccess, approvals, createLink}: {
 complete: (input: {query: Record<string, unknown>; cookieState: unknown}) => Promise<FlowComplete>;
 resolve: (identity: unknown) => Promise<DeskAccount | null>;
 issueNativeToken: (userId: string, role: string, companyId: string) => Promise<string>;
 /** Central access check. Required: without it every sign-in fails closed. */
 checkAccess?: (companyId: string, accessToken: string) => Promise<AccessDecision>;
 approvals?: ReturnType<typeof createAccessApprovals>;
 createLink?: CreateLink;
}) {
 return async function signIn(input: {query: Record<string, unknown>; cookieState: unknown}): Promise<SignInResult> {
  const flow = await complete(input);
  if (flow.ok === false) return {ok: false, reason: flow.reason as FlowFailure | string};
  const selection: VerifiedDeskCentralSelection = flow.selection;

  if (flow.link) {
   if (typeof createLink !== 'function') return {ok: false, reason: 'link_refused'};
   let linked = false;
   try {
    linked = await createLink({issuer: selection.issuer, subject: selection.subject, companyId: selection.companyId, userId: flow.link.userId});
   } catch {
    linked = false;
   }
   return linked === true ? {ok: true, mode: 'linked', link: flow.link} : {ok: false, reason: 'link_refused'};
  }

  if (typeof checkAccess !== 'function') return {ok: false, reason: 'central_access_denied', detail: 'not_configured'};
  let decision: AccessDecision;
  try {
   decision = await checkAccess(selection.companyId, flow.accessToken);
  } catch {
   decision = {allowed: false, reason: 'central_unavailable'};
  }
  if (decision.allowed !== true) return {ok: false, reason: 'central_access_denied', detail: decision.reason};
  approvals?.mark(selection);

  // Keep the resolved account so the caller can create the local refresh session.
  const holder: {account: DeskAccount | null} = {account: null};
  const gate = createDeskCentralSessionGate({
   resolve: async (identity) => {
    const account = await resolve(identity);
    holder.account = account;
    return account;
   },
   issueNativeToken,
  });
  const token = await gate(selection);
  // Local account is required. A missing or revoked link fails closed with a fixed reason.
  if (!token || !holder.account) return {ok: false, reason: 'no_local_account'};
  return {ok: true, mode: 'signed_in', token, account: holder.account};
 };
}
