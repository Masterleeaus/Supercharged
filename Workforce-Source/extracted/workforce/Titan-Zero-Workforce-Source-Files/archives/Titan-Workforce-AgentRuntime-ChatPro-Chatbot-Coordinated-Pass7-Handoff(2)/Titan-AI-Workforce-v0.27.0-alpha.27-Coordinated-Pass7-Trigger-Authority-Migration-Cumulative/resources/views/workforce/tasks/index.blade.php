@extends('panel.layout.app', ['disable_tblr' => true, 'layout_wide' => true])
@section('title', __('Workforce Work'))
@section('titlebar_subtitle', __('Persistent governed tasks, reviews, handoffs and exceptions.'))
@section('titlebar_actions') @include('titan-ai-workforce::components.titlebar-actions') @endsection
@section('content')
<div class="px-5 py-8">
<div class="overflow-hidden rounded-xl border bg-card"><div class="overflow-x-auto"><table class="w-full text-sm"><thead class="bg-foreground/[.03] text-left text-xs uppercase text-foreground/50"><tr><th class="p-4">{{ __('Task') }}</th><th class="p-4">{{ __('Owner') }}</th><th class="p-4">{{ __('State') }}</th><th class="p-4">{{ __('Risk') }}</th><th class="p-4">{{ __('Queue score') }}</th><th class="p-4">{{ __('Updated') }}</th></tr></thead><tbody>
@forelse($tasks as $task)
<tr class="border-t"><td class="p-4"><div class="font-medium">{{ $task->title }}</div><div class="mt-1 text-xs text-foreground/45">{{ $task->task_uuid }} @if($task->capability) · {{ $task->capability }} @endif</div></td><td class="p-4"><div>{{ $task->assignee?->name ?? __('Unassigned') }}</div><div class="text-xs text-foreground/45">{{ $task->division?->name }}</div></td><td class="p-4"><span class="rounded-full bg-foreground/5 px-2 py-1 text-[11px] font-semibold">{{ $task->status?->value }}</span></td><td class="p-4">{{ $task->risk_level }}</td><td class="p-4 font-semibold">{{ $task->queue_score }}</td><td class="p-4 text-foreground/60">{{ optional($task->last_activity_at ?? $task->updated_at)->diffForHumans() }}</td></tr>
@empty<tr><td colspan="6" class="p-10 text-center text-foreground/60">{{ __('No Workforce tasks yet. Proactive schedules and business events will create governed work here.') }}</td></tr>@endforelse
</tbody></table></div></div><div class="mt-5">{{ $tasks->links() }}</div>
</div>
@endsection
