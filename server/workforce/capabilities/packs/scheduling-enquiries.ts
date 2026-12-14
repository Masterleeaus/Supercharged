import type { CapabilityPack } from '../types.ts';

/** Scheduling & Enquiries: see docs/CAPABILITY_PACKS.md. Roles live in server/workforce/catalogue/roles. */
export const pack: CapabilityPack = {
  id: "scheduling-enquiries",
  version: '1.0.0',
  name: "Scheduling & Enquiries",
  description:
    "AI for the Front Desk WordPress plugin: an Assistant that answers website enquiries, and an Agent Team that works booking requests, callbacks and quote requests.",
  target: { kind: 'wordpress_plugin', slug: "titan-zero-scheduling-enquiries-manager", contract: 'tzfd-ai/1' },
  workload: "standard",
  releaseState: 'planned',
  assistant: { roleId: "front-desk-enquiry-reception" },
  team: {
    coordinator: "front-desk-supervisor",
    members: [
      {
        roleId: "front-desk-booking-coordinator",
        duties: [
          {
            id: "new-booking-check",
            trigger: { type: "event", event: "booking.created" },
            task: "Check the new booking request for missing details and draft a confirmation for a person to review.",
            tools: ["booking_requests.get", "availability.read", "customer_messages.draft"],
          },
          {
            id: "stale-booking-sweep",
            trigger: { type: "schedule", every: "1h" },
            task: "Find booking requests with no answer for over an hour and raise one staff task listing them.",
            tools: ["booking_requests.list", "staff_tasks.create"],
          },
        ],
      },
      {
        roleId: "front-desk-callback-follow-up",
        duties: [
          {
            id: "callback-capture",
            trigger: { type: "event", event: "message.received" },
            task: "If the new website message asks for a call back, raise a staff task with who, why and the best time.",
            tools: ["clients.get", "staff_tasks.create"],
          },
          {
            id: "afternoon-follow-up",
            trigger: { type: "schedule", every: "1d", at: "16:00" },
            task: "List booking requests with no reply today and draft a short follow-up for each, for a person to send.",
            tools: ["booking_requests.list", "customer_messages.draft"],
          },
        ],
      },
      {
        roleId: "front-desk-quote-intake",
        duties: [
          {
            id: "morning-quote-review",
            trigger: { type: "schedule", every: "1d", at: "09:00" },
            task: "Review quote requests captured since yesterday, draft questions for missing details, and raise a staff task for complete ones.",
            tools: ["estimates.list", "customer_messages.draft", "staff_tasks.create"],
          },
        ],
      },
    ],
  },
  notes: [
    "Switch on once the Front Desk contract serves assistant.turn and agent.run (issue 489).",
    "booking_requests.create needs a booking request table before the Team can capture bookings (issue 364).",
  ],
};
