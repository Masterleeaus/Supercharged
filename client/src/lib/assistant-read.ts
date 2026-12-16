export const assistantReadPath = "/api/desk/assistant/read";
const nouns = { clients: "customer", work_orders: "job", service_invoices: "overdue invoice" } as const;
type Source = keyof typeof nouns;
export type AssistantReadResult = { kind: "answer"; text: string; source: Source } | { kind: "draft"; text: string } | { kind: "unsupported" };
/** Longest Assistant draft shown; matches MAX_DRAFT_CHARS on the server. */
export const MAX_ASSISTANT_DRAFT_CHARS = 4000;
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype;
}
export function assistantQuestion(text: string): { text: string } {
  const clean = text.trim();
  if (!clean || clean.length > 256) throw new Error("Enter a question of up to 256 characters.");
  return { text: clean };
}
export function parseAssistantRead(body: unknown): AssistantReadResult {
  if (!record(body) || !record(body.data)) throw new Error("Assistant response unavailable.");
  const result = body.data;
  if (result.kind === "unsupported" && Object.keys(result).length === 1) return { kind: "unsupported" };
  if (result.kind === "draft") {
    if (Object.keys(result).length !== 2 || typeof result.text !== "string" || !result.text.trim() || result.text.length > MAX_ASSISTANT_DRAFT_CHARS) {
      throw new Error("Assistant response unavailable.");
    }
    return { kind: "draft", text: result.text };
  }
  if (result.kind !== "answer" || typeof result.source !== "string" || !Object.hasOwn(nouns, result.source) ||
      typeof result.count !== "number" || !Number.isSafeInteger(result.count) || result.count < 0 || typeof result.text !== "string") {
    throw new Error("Assistant response unavailable.");
  }
  const source = result.source as Source;
  const noun = nouns[source];
  return { kind: "answer", text: "Your company has " + result.count + " " + noun + (result.count === 1 ? "." : "s."), source };
}
