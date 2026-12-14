import type { CapabilityPack } from '../types.ts';

/** Scheduling & Enquiries capability pack (issue 489). Roles live in server/workforce/catalogue/roles. Guide: docs/CAPABILITY_PACKS.md. */
export const pack: CapabilityPack = {
  id: "scheduling-enquiries",
  version: '2.0.0',
  name: "Scheduling & Enquiries",
  description:
    "Website enquiries and booking requests, including the Front Desk plugin's five roles: reception, booking coordination, callbacks, quote intake and routing.",
  recordOwner: "scheduling",
  primaryTeams: ["sales", "customer-service", "operations"],
  workload: "standard",
  releaseState: 'planned',
  assistant: { roleId: "front-desk-enquiry-reception" },
  roles: [
    {
      roleId: "front-desk-enquiry-reception",
      teams: ["customer-service"],
    },
    {
      roleId: "front-desk-supervisor",
      teams: ["customer-service"],
    },
    {
      roleId: "front-desk-callback-follow-up",
      teams: ["customer-service"],
      duties: [
        {
          id: "callback-capture",
          trigger: {
            type: "event",
            event: "message.received",
          },
          task: "If the new website message asks for a call back, raise a staff task with who, why and the best time.",
          tools: ["clients.get", "staff_tasks.create"],
        },
        {
          id: "afternoon-follow-up",
          trigger: {
            type: "schedule",
            every: "1d",
            at: "16:00",
          },
          task: "List booking requests with no reply today and draft a short follow-up for each, for a person to send.",
          tools: ["booking_requests.list", "customer_messages.draft"],
        },
      ],
    },
    {
      roleId: "front-desk-booking-coordinator",
      teams: ["operations"],
      duties: [
        {
          id: "new-booking-check",
          trigger: {
            type: "event",
            event: "booking.created",
          },
          task: "Check the new booking request for missing details and draft a confirmation for a person to review.",
          tools: ["booking_requests.get", "availability.read", "customer_messages.draft"],
        },
        {
          id: "stale-booking-sweep",
          trigger: {
            type: "schedule",
            every: "1h",
          },
          task: "Find booking requests with no answer for over an hour and raise one staff task listing them.",
          tools: ["booking_requests.list", "staff_tasks.create"],
        },
      ],
    },
    {
      roleId: "front-desk-quote-intake",
      teams: ["sales"],
      duties: [
        {
          id: "morning-quote-review",
          trigger: {
            type: "schedule",
            every: "1d",
            at: "09:00",
          },
          task: "Review quote requests captured since yesterday, draft questions for missing details, and raise a staff task for complete ones.",
          tools: ["estimates.list", "customer_messages.draft", "staff_tasks.create"],
        },
      ],
    },
  ],
  notes: [
    "Scheduled stays the booking authority: agents draft and raise tasks, they never write calendar state (issue 489).",
    "Switch on once the Front Desk contract serves assistant.turn and agent.run (issue 477).",
    "booking_requests.create needs a booking request table first (issue 364).",
  ],
};
