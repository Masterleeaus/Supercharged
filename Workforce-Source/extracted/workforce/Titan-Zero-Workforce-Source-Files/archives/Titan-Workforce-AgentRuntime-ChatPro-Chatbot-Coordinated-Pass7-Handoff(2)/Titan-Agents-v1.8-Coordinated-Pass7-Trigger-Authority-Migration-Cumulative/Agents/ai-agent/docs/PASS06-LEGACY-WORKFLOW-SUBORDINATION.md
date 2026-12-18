# Coordinated Pass 6 — Legacy Workflow Subordination

`WorkflowEngine` is now an interaction-recipe executor. It directly runs only `ai_call`, `generate_report`, and conditional `path` sequencing. `send_message`, memory/workflow mutation, add-on actions and unknown actions are emitted as Workforce-governed proposals and the legacy run becomes `awaiting_governance`.
