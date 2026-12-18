# Smart Tasks (#613)

Smart Tasks are the third way Titan Zero's AI works, beside the Assistant you ask and the five Agent Teams
(#489). A Smart Task is a small rule a business owner turns on: "when this happens, check these things, then do
these steps". Most steps are plain actions. A step calls AI only when it needs judgement, such as sorting an
enquiry or writing a summary.

The implementation is under `server/workforce/smart-tasks/`. Verify mounted routes, persistence and event processing against current source and release evidence. The launch outcomes are booking reminder, quote follow-up, overdue invoice reminder and safe job completion; use the outcome settings and approval controls in the workspace.

## A task, in order

1. **Trigger.** One of: a schedule (`every 1h`, `at 08:00` in the company's local time), a business event (for
   example `booking.created`), a threshold on a number, a webhook, or a manual start.
2. **Conditions.** Simple checks on the trigger's facts, all of which must pass. If any fails, the run is skipped,
   not failed.
3. **Steps.** Up to 20, run in order. Each is one of:
   - an **action** from the allowlist below;
   - an **AI step**, with a purpose, an instruction, named inputs from earlier steps, an output shape the answer
     must match, a token limit, and what to do if it fails (skip, or escalate);
   - a **stop**.
   A step may have its own `when` check and may read the output of earlier steps only.
4. **Escalation.** If a step still fails after its retries, the run times out, or an AI step falls back to a
   person, the task's escalation action runs once with the task name and the reason.

## Safety rules

- Actions come only from a fixed allowlist. Each has a risk: read, write, or **approval**. An approval action
  pauses the run until a person approves it, then the run resumes where it stopped.
- Every action names the Titan Zero module whose records it touches: platform, business management, scheduling
  or workforce capability (#615). A Smart Task goes through that module, never another module's tables.
- The company comes from the task, never from the trigger's data. Conditions cannot read `companyId`, and the
  path reader refuses `__proto__`, `prototype` and `constructor`.
- Each trigger runs once: a run key (company, task, version, trigger) is claimed before any step, so a repeated
  event does nothing.
- Retries are limited, and each action gets an idempotency key (run key plus step id).
- The run has a time limit. Time spent waiting for approval does not count.
- At most 3 AI steps per task, at most 4,000 tokens per AI step, and the company's token budget is checked first.
- Schedules run no more often than every 15 minutes.
- The run receipt keeps step ids, outcomes and timing, not the data that passed through.

## Actions today

Read: `reports.daily_metrics`, `enquiries.find_duplicate`, `competencies.expiring`, `invoices.overdue_summary`.

Write: `staff_tasks.create`, `escalations.create`, `notify.managers`, `messages.draft`.

Needs approval: `messages.send`, `reminders.schedule`, `invoices.prepare`.

Adding one means adding it to `SMART_TASK_ACTIONS` in `actions.ts`, with its risk and module, and giving the
action port a handler for it.

## Lifecycle

A task is draft, active, paused or cancelled. A run is running, awaiting approval, completed, failed or cancelled.
`lifecycle.ts` holds the allowed moves. Only active tasks are registered for triggers.

## Templates

Six starting points, each made into a draft copy for the company with `instantiateTemplate`:

- New enquiry routing
- Booking confirmation reminder
- Daily business digest
- Overdue invoice check
- Credential expiry check
- Low stock alert

## Not done yet

- Storage for tasks and runs, and the approval queue.
- The real action port (calling each module) and the AI port (the shared runtime).
- Routes and the screens to create, test and switch tasks on.
- Wiring the event triggers to the live bridge events (`booking.created` and `message.received` are live today).
