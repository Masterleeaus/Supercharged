@extends('panel.layout.app', ['disable_tblr' => true, 'layout_wide' => true])
@section('title', __('AI Team Center'))
@section('titlebar_subtitle', __('Your digital organisation, grouped by real business division.'))
@section('titlebar_actions') @include('titan-ai-workforce::components.titlebar-actions') @endsection
@section('content')
<div class="px-5 py-8 space-y-6">
@foreach($divisions as $division)
    @php($visibleMembers = $division->members->reject(fn($m) => (bool) data_get($m->metadata ?? [], 'internal', false))->sortBy(fn($m) => $m->tier?->value ?? 9))
    <section class="rounded-xl border bg-card p-6">
        <div class="flex items-start justify-between gap-4"><div><h2 class="m-0 text-xl font-semibold">{{ $division->name }}</h2><p class="mt-1 max-w-3xl text-sm text-foreground/60">{{ $division->purpose }}</p></div><span class="rounded-full bg-foreground/5 px-3 py-1 text-xs">{{ $visibleMembers->where('is_active', true)->count() }} {{ __('active staff') }}</span></div>
        <div class="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        @forelse($visibleMembers as $member)
            <article class="rounded-xl border p-4">
                <div class="flex justify-between gap-3"><div><div class="font-semibold">{{ $member->name }}</div><div class="text-sm text-foreground/60">{{ $member->role }}</div></div><div class="flex flex-col items-end gap-1"><span class="h-fit rounded-full px-2 py-1 text-[10px] font-semibold bg-foreground/5">{{ $member->lifecycle_state?->value ?? __('LEGACY') }}</span><span class="text-[10px] text-foreground/45">{{ $member->status?->value }}</span></div></div>
                <p class="mt-3 line-clamp-2 text-sm text-foreground/70">{{ $member->purpose }}</p>
                <div class="mt-4 grid grid-cols-2 gap-2 text-xs"><div><span class="text-foreground/40">{{ __('Tier') }}</span><br>{{ $member->tier?->value }} — {{ $member->tier?->label() }}</div><div><span class="text-foreground/40">{{ __('Reports to') }}</span><br>{{ $member->manager?->name ?? __('Titan AI Core / Owner') }}</div><div><span class="text-foreground/40">{{ __('Risk ceiling') }}</span><br>{{ $member->risk_ceiling }}</div><div><span class="text-foreground/40">{{ __('Maturity') }}</span><br>{{ $member->maturity_level }}</div></div>
                <div class="mt-3 text-[11px] text-foreground/45"><div>{{ __('Owner') }}: {{ $member->role_owner_extension }}</div><div>{{ __('Role definition') }}: {{ $member->role_definition_id }}</div>@if($member->replacementFor)<div>{{ __('Replacement') }}: {{ $member->replacementFor->name }}</div>@endif</div>
                @if($canManageStaff)
                    <div class="mt-4 flex flex-wrap gap-2 border-t pt-3">
                        @if(($member->lifecycle_state?->value ?? '') === 'ACTIVE')
                            <form method="POST" action="{{ route('dashboard.user.titan-workforce.staff.suspend', $member) }}">@csrf<button class="rounded-lg border px-3 py-1.5 text-xs" type="submit">{{ __('Suspend') }}</button></form>
                        @elseif(($member->lifecycle_state?->value ?? '') === 'SUSPENDED')
                            <form method="POST" action="{{ route('dashboard.user.titan-workforce.staff.resume', $member) }}">@csrf<button class="rounded-lg border px-3 py-1.5 text-xs" type="submit">{{ __('Resume') }}</button></form>
                        @endif
                        @if(($member->lifecycle_state?->value ?? '') !== 'RETIRED')
                            <form method="POST" action="{{ route('dashboard.user.titan-workforce.staff.retire', $member) }}" onsubmit="return confirm('{{ __('Retire this staff member? Historical tasks will be preserved.') }}')">@csrf<button class="rounded-lg border px-3 py-1.5 text-xs" type="submit">{{ __('Retire') }}</button></form>
                        @endif
                    </div>
                @endif
            </article>
        @empty
            <div class="col-span-full rounded-xl border border-dashed p-6 text-sm text-foreground/60">{{ __('No staff in this division yet.') }}</div>
        @endforelse
        </div>
    </section>
@endforeach
</div>
@endsection
