# Public widget token: threat model and limits (issue #324)

The website widget is embedded on a customer's site with a public embed token. Anyone who views the page
can read the token. This note says what the token and the domain allowlist protect, and what they do not.

## What the token is

- An identifier for one widget, not a secret and not a login. It lets a browser fetch the widget's public
  config and start a visitor session.
- Staff can regenerate it (`widgetService.regenerateEmbedToken`). Old embeds stop working at once.

## Domain allowlist

- `GET /widget/config/:token` and `POST /widget/session/start` read the page's domain from `Origin`, then
  `Referer` (`server/modules/widget/domain-gate.ts`).
- With a non-empty allowlist, a request whose domain is not on the list is refused with 403. A request
  with **no** `Origin` and no `Referer` is also refused (fail closed). Malformed, `null`, `file:` and
  credential-bearing origins are never trusted.
- The `visitorDomain` body field is untrusted and is checked against the same list.
- Tests: `tests/security/widget-domain-session-gate.test.mjs`,
  `tests/modules/widget-domain-allowlist-fail-closed.test.mjs`, `tests/security/widget-config-cache.test.mjs`.

## What the allowlist cannot do

- `Origin` and `Referer` are set by the browser. A script outside a browser (curl, a server) can send any
  value. The allowlist stops other **websites** from embedding the widget in a visitor's browser; it does
  not stop a determined non-browser client.
- So nothing behind the token may be private. The config answer holds only display settings, whether the
  business is open, whether a call can start (credits and concurrent-call slots as one yes or no and a
  reason code), the voice engine, and the id and display name of the voice credential the widget will use.
  It holds no contact data, no credential values or keys, and no balances. The credential id and name are
  internal labels; whether they need to be public is an open question for the owner.

## Abuse limits

- Every public widget route is behind `apiRateLimiter` (60 requests per minute per caller).
- Session start also checks business hours, the owner's credits and the widget's concurrent-call limit
  before any paid call starts, so a forged origin cannot run up more calls than the widget allows.
- Tenant boundary: each lookup is by token to one widget and its owner; a token never reads another
  company's widget.

## Caching

- The config answer depends on the caller's origin and on live state, so the handler sets
  `Cache-Control: no-store` and `Vary: Origin, Referer` before any answer, including 403 and 404.
  A shared cache or CDN must not store it or serve one site's answer to another.

## Still to check in a live environment

- Behaviour in real browsers on an allowed and a refused site, through the production CDN, with a
  disposable widget. This needs a deployed staging app and is an owner step.
