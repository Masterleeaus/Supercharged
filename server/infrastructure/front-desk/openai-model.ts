/** The model behind Front Desk's hosted AI features, through OpenAI's HTTP API.
 * Key: OPENAI_API_KEY. Chat model: TZFD_AI_MODEL (default gpt-4o-mini). Embeddings: text-embedding-3-small.
 * Returns null when no key is set, so the AI endpoint answers service_error and the plugin stays local.
 *
 * Spending cap (Front Desk #542): `info` tells the meter which models are used and how large a request can be,
 * so it can reserve the most a call could cost before it is sent. Answers carry the provider's own usage counts,
 * model version and request id for the receipt. Failures throw ModelCallError, which says whether the provider
 * may have charged for the call. No automatic retries here: the service decides, and each attempt is metered.
 */
import type {FrontDeskModel} from './service.ts';
import {ModelCallError} from './free-ai-budget.ts';

type Fetch = (url: string, init: {method: string; headers: Record<string, string>; body: string; signal: AbortSignal; redirect: 'error'}) =>
 Promise<{ok: boolean; status: number; headers?: {get(name: string): string | null}; json(): Promise<unknown>}>;

export const FRONT_DESK_SYSTEM_PROMPT = [
 'You answer questions from visitors on a trades business website (for example plumbing, electrical, cleaning or building work).',
 'Answer in the language code you are given. Keep it to three short sentences at most.',
 'Do not invent prices, availability, licences, guarantees or contact details. When the answer depends on this business,',
 'say the team can confirm it and suggest using the booking or contact form on the site.',
 'Do not give medical, legal or safety-critical instructions beyond advising to contact a licensed professional or emergency services.',
].join(' ');

/** Most output tokens one answer may use. Also the output side of the spending reservation. */
export const FRONT_DESK_MAX_OUTPUT_TOKENS = 300;
export const FRONT_DESK_EMBEDDING_MODEL = 'text-embedding-3-small';

export const answerMessages = (question: string, lang: string): string[] => [
 FRONT_DESK_SYSTEM_PROMPT,
 `Language: ${lang}\nVisitor question: ${question}`,
];

/** 429 and 4xx answers mean OpenAI refused before running the model (nothing billed). 5xx, timeouts and network
 * failures may have run it, so the meter keeps the whole reservation. */
function httpError(kind: string, status: number): ModelCallError {
 if (status === 429) return new ModelCallError(`${kind} rate limited (429)`, 'no', true);
 if (status >= 400 && status < 500 && status !== 408) return new ModelCallError(`${kind} refused (${status})`, 'no', false);
 return new ModelCallError(`${kind} failed (${status})`, 'unknown', true);
}

/** The fields read from an OpenAI answer. Everything is checked before use. */
type OpenAiBody = {
 id?: unknown;
 model?: unknown;
 choices?: {message?: {content?: unknown}}[];
 data?: {embedding?: unknown}[];
 usage?: {prompt_tokens?: unknown; completion_tokens?: unknown; total_tokens?: unknown};
} | null;

async function send(fetchImpl: Fetch, kind: string, url: string, init: Parameters<Fetch>[1]) {
 let res: Awaited<ReturnType<Fetch>>;
 try {
  res = await fetchImpl(url, init);
 } catch (error) {
  throw new ModelCallError(`${kind} did not complete: ${(error as Error)?.name ?? 'error'}`, 'unknown', true);
 }
 if (!res.ok) throw httpError(kind, res.status);
 let body: OpenAiBody;
 try {
  body = (await res.json()) as OpenAiBody;
 } catch {
  throw new ModelCallError(`${kind} answer was not JSON`, 'unknown', false);
 }
 const requestId = res.headers?.get?.('x-request-id') ?? null;
 return {body, requestId};
}

const count = (n: unknown): number | undefined => (typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : undefined);

export function createOpenAiFrontDeskModel({env = process.env, fetchImpl = fetch as unknown as Fetch, timeoutMs = 7000}: {
 env?: Record<string, string | undefined>;
 fetchImpl?: Fetch;
 timeoutMs?: number;
} = {}): FrontDeskModel | null {
 const apiKey = env.OPENAI_API_KEY?.trim();
 if (!apiKey) return null;
 const chatModel = env.TZFD_AI_MODEL?.trim() || 'gpt-4o-mini';
 const headers = {authorization: `Bearer ${apiKey}`, 'content-type': 'application/json'};

 return {
  info: {provider: 'openai', chatModel, embeddingModel: FRONT_DESK_EMBEDDING_MODEL, maxOutputTokens: FRONT_DESK_MAX_OUTPUT_TOKENS},
  async answer({question, lang}) {
   const [system, user] = answerMessages(question, lang);
   const {body: out, requestId} = await send(fetchImpl, 'model request', 'https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    redirect: 'error',
    headers,
    // The plugin's own timeout is 8 seconds, so the model call must finish sooner.
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
     model: chatModel,
     store: false,
     temperature: 0.2,
     max_tokens: FRONT_DESK_MAX_OUTPUT_TOKENS,
     messages: [
      {role: 'system', content: system},
      {role: 'user', content: user},
     ],
    }),
   });
   return {
    // Never stringify structured or malformed provider content into a visitor answer.
    text: typeof out?.choices?.[0]?.message?.content === 'string' ? out.choices[0].message.content : '',
    tokensIn: count(out?.usage?.prompt_tokens),
    tokensOut: count(out?.usage?.completion_tokens),
    modelVersion: typeof out?.model === 'string' ? out.model : null,
    requestId: typeof out?.id === 'string' ? out.id : requestId,
   };
  },
  async embed(text) {
   const {body: out, requestId} = await send(fetchImpl, 'embedding request', 'https://api.openai.com/v1/embeddings', {
    method: 'POST',
    redirect: 'error',
    headers,
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({model: FRONT_DESK_EMBEDDING_MODEL, input: text}),
   });
   return {
    // Reject invalid vectors rather than silently coercing entries to zero downstream.
    embedding: Array.isArray(out?.data?.[0]?.embedding) && out.data[0].embedding.every((v: unknown) => typeof v === 'number' && Number.isFinite(v))
     ? (out.data[0].embedding as number[]) : [],
    tokens: count(out?.usage?.total_tokens ?? out?.usage?.prompt_tokens),
    modelVersion: typeof out?.model === 'string' ? out.model : null,
    requestId,
   };
  },
 };
}
