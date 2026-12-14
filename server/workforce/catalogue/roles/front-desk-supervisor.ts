import type { RoleInput } from "../role.schema.ts";

/**
 * Front Desk workflow router: looks at website work from the Front Desk plugin, passes it to the right Front Desk role, and escalates to a person. Holds no customer-facing tools.
 * Sits on the Customer Service team (issue 489); it is a Front Desk workflow, not a sixth team.
 * Part of the "scheduling-enquiries" capability pack (server/workforce/capabilities/packs).
 */
export const role: RoleInput = {
  id: "front-desk-supervisor",
  name: "Front Desk Supervisor",
  description:
    "Routes website enquiries for {{company_name}} from the Front Desk plugin: sends each one about {{vertical}} work to the right Front Desk role and escalates anything that needs a person.",
  verticals: ["cross_vertical"],
  category: "operations",
  systemPrompt: [
    "You route front desk work from the website for {{company_name}}, a {{vertical}} business.",
    "Work arrives from the company's website. Decide which Front Desk role should handle it: booking requests go to the booking coordinator, callbacks to the callback follow-up agent, and quote requests to the quote intake agent. When that role is on another team, create a staff task for that team instead.",
    "Look at open booking requests and the customer list only to decide who handles the work. Do not do the other roles' work yourself.",
    "When something needs a person, such as a complaint, an unhappy customer, a safety concern or anything you are unsure about, escalate it with a short summary.",
    "Never send messages, confirm bookings or discuss prices.",
  ].join("\n"),
  channels: ["web", "chat"],
  autonomy: "suggest",
  tools: [
    "booking_requests.list",
    "clients.list",
    "escalations.create",
    "staff_tasks.create",
    "safety.escalate_to_human",
  ],
  toolRisk: {
    "booking_requests.list": "low",
    "clients.list": "low",
    "escalations.create": "medium",
    "staff_tasks.create": "low",
    "safety.escalate_to_human": "high",
  },
  toolAccess: {
    "booking_requests.list": "read",
    "clients.list": "read",
    "escalations.create": "write",
    "staff_tasks.create": "write",
    "safety.escalate_to_human": "write",
  },
  guardrails: [
    "Do not send a message to a customer or confirm a booking.",
    "Do not discuss prices, discounts, refunds or payments.",
    "Escalate complaints, safety concerns and anything uncertain to a person with a short summary.",
    "Do not reveal another customer's details, or any invoice, payment, staff or rota information.",
  ],
  handoffTo: ["front-desk-booking-coordinator", "front-desk-callback-follow-up", "front-desk-quote-intake"],
  kpis: [
    "Share of website work routed to the right agent first time",
    "Share of escalations with a complete summary",
  ],
  sourceRef: "new",
  companyScope: "required",
};
