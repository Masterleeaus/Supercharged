/** The model behind Front Desk's hosted AI features, through OpenAI's HTTP API.
 * Key: OPENAI_API_KEY. Chat model: TZFD_AI_MODEL (default gpt-4o-mini). Embeddings: text-embedding-3-small.
 * Returns null when no key is set, so the AI endpoint answers service_error and the plugin stays local.
 */
import type {FrontDeskModel} from './service.ts';

type Fetch = (url: string, init: {method: string; headers: Record<string, string>; body: string; signal: AbortSignal}) =>
 Promise<{ok: boolean; status: number; json(): Promise<any>}>;

const SYSTEM = [
 'You answer questions from visitors on a trades business website (for example plumbing, electrical, cleaning or building work).',
 'Answer in the language code you are given. Keep it to three short sentences at most.',
 'Do not invent prices, availability, licences, guarantees or contact details. When the answer depends on this business,',
 'say the team can confirm it and suggest using the booking or contact form on the site.',
 'Do not give medical, legal or safety-critical instructions beyond advising to contact a licensed professional or emergency services.',
].join(' ');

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
  async answer({question, lang}) {
   const res = await fetchImpl('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers,
    // The plugin's own timeout is 8 seconds, so the model call must finish sooner.
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
     model: chatModel,
     temperature: 0.2,
     max_tokens: 300,
     messages: [
      {role: 'system', content: SYSTEM},
      {role: 'user', content: `Language: ${lang}\nVisitor question: ${question}`},
     ],
    }),
   });
   if (!res.ok) throw new Error(`model request failed (${res.status})`);
   const out = await res.json();
   return {
    text: String(out?.choices?.[0]?.message?.content ?? ''),
    tokensIn: Number(out?.usage?.prompt_tokens ?? 0),
    tokensOut: Number(out?.usage?.completion_tokens ?? 0),
   };
  },
  async embed(text) {
   const res = await fetchImpl('https://api.openai.com/v1/embeddings', {
    method: 'POST',
    headers,
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({model: 'text-embedding-3-small', input: text}),
   });
   if (!res.ok) throw new Error(`embedding request failed (${res.status})`);
   const out = await res.json();
   return {embedding: out?.data?.[0]?.embedding ?? [], tokens: Number(out?.usage?.total_tokens ?? 0)};
  },
 };
}
