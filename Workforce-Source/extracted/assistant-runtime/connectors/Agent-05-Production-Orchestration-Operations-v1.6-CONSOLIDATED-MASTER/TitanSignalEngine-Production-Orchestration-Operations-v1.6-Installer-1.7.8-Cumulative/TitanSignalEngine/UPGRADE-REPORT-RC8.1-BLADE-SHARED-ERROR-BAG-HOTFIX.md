# Titan Signal Engine v0.20.0-rc.8.1 — Blade Shared Error-Bag Hotfix

## Host failure

The live rc.8 Super Admin Overview rendered through `panel.layout.app`, but the host threw `Call to a member function any() on int` when the layout executed Laravel's standard `$errors->any()` validation-message check.

## Root cause

`resources/views/admin-rc8/overview.blade.php` assigned the Signal numeric error count to `$errors`. Blade child and parent layouts share the same render scope, so that assignment replaced Laravel's shared `Illuminate\Support\ViewErrorBag` with an integer before the parent layout rendered.

## Fix

- Rename the local Signal metric to `$errorCount`.
- Move the eight Super Admin templates to `resources/views/admin-rc8-1` and update `AdminController` plus partial includes to use the fresh namespace, preventing compiled rc.8 child view reuse.
- Extend the Super Admin information-architecture regression so all eight page sources fail certification if they assign to `$errors`.
- Preserve the existing parent + eight child navigation hierarchy and all governed backend contracts.

## Database / contract impact

- Migrations added: **0**.
- Existing migration count: **22**.
- Event schema changes: **0**.
- Permission/capability changes: **0**.
- Menu hierarchy changes: **0**.

## Host follow-up

Install rc.8.1 over rc.8 and reopen Signal Engine Overview. The page should render through `panel.layout.app` without changing the host layout. Full production-host certification remains pending until the strict host certification command passes.
