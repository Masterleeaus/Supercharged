/** Framework-free start and callback handlers for Central sign-in.
 * The Express wiring lives in server/routes/core/central-sso-routes.ts. Failures return fixed
 * codes only; provider errors, tokens and secrets are never echoed back.
 */
import {TXN_COOKIE, txnCookieHeader, clearTxnCookieHeader, type FlowStart, type LinkIntent} from './oidc-flow.ts';
import type {DeskAccount} from './account-resolver.ts';
import type {SignInResult} from './sign-in.ts';

export type SsoRequest = {query: Record<string, unknown>; cookies?: Record<string, unknown>; headers: Record<string, unknown>; ip?: string};
export type SsoResponse = {
 status(code: number): SsoResponse;
 json(body: unknown): unknown;
 setHeader(name: string, value: string | string[]): unknown;
 redirect(status: number, url: string): unknown;
};

export const CALLBACK_PATH = '/api/auth/central/callback';
export const START_PATH = '/api/auth/central/start';
/** Central's product OIDC paths for Supercharged (Central: applications.ts, legacy app id desk).
 * The Logto application's redirect URI is https://<supercharged host>/auth/titan/desk/callback. */
export const TITAN_START_PATH = '/auth/titan/desk/start';
export const TITAN_CALLBACK_PATH = '/auth/titan/desk/callback';
export const TITAN_LOGOUT_PATH = '/auth/titan/desk/logout';
/** Authenticated: a signed-in user starts connecting their Central identity. Returns {url}. */
export const LINK_START_PATH = '/api/auth/central/link';
/** Public: whether the "Sign in with Titan Central" button should show. Returns {enabled}. */
export const STATUS_PATH = '/api/auth/central/status';

/** Fixed, non-sensitive codes the browser may see after a failed callback. */
export function publicFailureCode(reason: string): string {
 switch (reason) {
  case 'no_local_account': return 'not_linked';
  case 'central_access_denied': return 'access_denied';
  case 'company_selection_required': return 'choose_company';
  case 'link_refused': return 'link_refused';
  case 'state_mismatch': case 'unknown_state': return 'expired';
  case 'provider_error': return 'cancelled';
  default: return 'failed';
 }
}

export function createCentralSsoHandlers({flow, signIn, establishSession, landingPath = '/', failurePath, linkedPath}: {
 flow: {start(options?: {link?: LinkIntent}): Promise<FlowStart>};
 signIn: (input: {query: Record<string, unknown>; cookieState: unknown}) => Promise<SignInResult>;
 /** Creates the local refresh session for a verified account. Returns false to refuse. */
 establishSession: (account: DeskAccount, req: SsoRequest, res: SsoResponse) => Promise<boolean>;
 landingPath?: string;
 /** When set, a failed callback redirects here with ?central_error=<code>. Otherwise it answers 401 JSON. */
 failurePath?: string;
 /** Where link mode lands after a successful link. Defaults to landingPath. */
 linkedPath?: string;
}) {
 const fail = (res: SsoResponse, status: number, reason: string): void => {
  if (failurePath) {
   res.redirect(302, `${failurePath}${failurePath.includes('?') ? '&' : '?'}central_error=${publicFailureCode(reason)}`);
   return;
  }
  res.status(status).json({error: 'central_sign_in_failed'});
 };
 return {
  /** Link mode start, for an already authenticated user. The caller proves the session and passes the intent. */
  async startLink(link: LinkIntent, res: SsoResponse): Promise<void> {
   try {
    const started = await flow.start({link});
    if (started.ok === false) {
     res.status(503).json({error: 'central_sign_in_unavailable'});
     return;
    }
    res.setHeader('Set-Cookie', txnCookieHeader(started.state));
    res.status(200).json({url: started.redirectUrl});
   } catch {
    res.status(503).json({error: 'central_sign_in_unavailable'});
   }
  },

  async start(req: SsoRequest, res: SsoResponse): Promise<void> {
   try {
    const started = await flow.start();
    if (started.ok === false) {
     res.status(503).json({error: 'central_sign_in_unavailable'});
     return;
    }
    res.setHeader('Set-Cookie', txnCookieHeader(started.state));
    res.redirect(302, started.redirectUrl);
   } catch {
    res.status(503).json({error: 'central_sign_in_unavailable'});
   }
  },

  async callback(req: SsoRequest, res: SsoResponse): Promise<void> {
   // The transaction cookie is single use: clear it on every outcome.
   res.setHeader('Set-Cookie', clearTxnCookieHeader());
   try {
    const cookieState = req.cookies?.[TXN_COOKIE];
    const result = await signIn({query: req.query, cookieState});
    if (result.ok === false) {
     fail(res, 401, result.reason);
     return;
    }
    if (result.mode === 'linked') {
     res.redirect(302, linkedPath ?? landingPath);
     return;
    }
    const established = await establishSession(result.account, req, res);
    if (!established) {
     fail(res, 401, 'no_local_account');
     return;
    }
    res.redirect(302, landingPath);
   } catch {
    fail(res, 500, 'failed');
   }
  },
 };
}
