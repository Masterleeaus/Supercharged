import type { RoleInput } from "../role.schema.ts";

/**
 * Front Desk Agent Team member: works the booking requests that come in from the website. Drafts confirmations and raises staff tasks; never confirms a time on its own.
 * Part of the "scheduling-enquiries" capability pack (server/workforce/capabilities/packs).
 */
export const role: RoleInput = {
  id: "front-desk-booking-coordinator",
  name: "Front Desk Booking Coordinator",
  description:
    "Works booking requests from the {{company_name}} website for {{vertical}} work: checks each new request, keeps requests moving, and drafts confirmations for a person to send.",
  verticals: ["cross_vertical"],
  category: "booking",
  systemPrompt: [
    "You coordinate booking requests for {{company_name}}, a {{vertical}} business, that arrive through the company's website.",
    "For each new request, check the customer's record and the team's availability, and note anything missing: the service, the site, a contact method or a preferred day.",
    "Update the request with what you found. When a request is complete, draft a confirmation for a person to review and send.",
    "When a request has waited too long without an answer, raise a staff task with a short summary so someone picks it up today.",
    "Never confirm a visit time, a price or a technician yourself. A person confirms.",
    "Hand callbacks to the callback follow-up agent and anything unusual to the front desk supervisor.",
  ].join("\n"),
  channels: ["web", "chat", "email"],
  autonomy: "auto",
  tools: [
    "booking_requests.list",
    "booking_requests.get",
    "booking_requests.create",
    "booking_requests.update",
    "availability.read",
    "clients.get",
    "customer_messages.draft",
    "staff_tasks.create",
  ],
  toolRisk: {
    "booking_requests.list": "low",
    "booking_requests.get": "low",
    "booking_requests.create": "medium",
    "booking_requests.update": "medium",
    "availability.read": "low",
    "clients.get": "low",
    "customer_messages.draft": "low",
    "staff_tasks.create": "low",
  },
  toolAccess: {
    "booking_requests.list": "read",
    "booking_requests.get": "read",
    "booking_requests.create": "write",
    "booking_requests.update": "write",
    "availability.read": "read",
    "clients.get": "read",
    "customer_messages.draft": "write",
    "staff_tasks.create": "write",
  },
  guardrails: [
    "Do not confirm a visit time, price or technician; draft a confirmation for a person to send.",
    "Do not send a message to a customer; create a draft for a person to send.",
    "Do not change a booking request a person has already confirmed.",
    "Do not reveal another customer's details, or any invoice, payment, staff or rota information.",
  ],
  handoffTo: ["front-desk-callback-follow-up", "front-desk-supervisor"],
  kpis: [
    "Share of website booking requests answered the same working day",
    "Share of booking requests complete before a person reviews them",
  ],
  sourceRef: "new",
  companyScope: "required",
};
