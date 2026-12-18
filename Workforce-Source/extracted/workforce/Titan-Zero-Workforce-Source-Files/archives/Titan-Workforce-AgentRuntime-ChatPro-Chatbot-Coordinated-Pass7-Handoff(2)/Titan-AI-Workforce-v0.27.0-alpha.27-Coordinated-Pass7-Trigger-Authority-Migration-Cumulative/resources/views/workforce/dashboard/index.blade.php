@extends('panel.layout.app', ['disable_tblr' => true, 'layout_wide' => true])
@section('title', __('Titan AI Workforce'))
@section('titlebar_subtitle', __('Run a governed digital organisation with real staff roles, managers and proactive work.'))
@section('titlebar_actions') @include('titan-ai-workforce::components.titlebar-actions') @endsection
@section('content')
<div class="px-5 py-8">
    <div class="grid gap-4 md:grid-cols-4">
        @foreach ([['Open work',$openTasks,'briefcase'],['Manager review',$reviewTasks,'shield-check'],['Blocked / escalated',$blockedTasks,'alert-triangle'],['Working now',$workingMembers,'users']] as [$label,$value,$icon])
            <div class="rounded-xl border bg-card p-5 shadow-sm"><div class="text-xs font-medium uppercase text-foreground/50">{{ __($label) }}</div><div class="mt-2 text-3xl font-semibold">{{ $value }}</div></div>
        @endforeach
    </div>
    <div class="mt-8 rounded-xl border bg-card p-6">
        <div class="flex flex-wrap items-center justify-between gap-3"><div><h2 class="m-0 text-xl font-semibold">{{ __('AI Team') }}</h2><p class="mt-1 text-sm text-foreground/60">{{ __('Managers and specialists currently active in this business.') }}</p></div><div class="flex gap-2"><x-button href="{{ route('dashboard.user.titan-workforce.control-room') }}" variant="outline">{{ __('Control Room') }}</x-button><x-button href="{{ route('dashboard.user.titan-workforce.team') }}" variant="outline">{{ __('Open Team Center') }}</x-button></div></div>
        <div class="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            @forelse($members->take(12) as $member)
                <div class="rounded-xl border p-4"><div class="flex items-start justify-between gap-3"><div><div class="font-semibold">{{ $member->name }}</div><div class="text-sm text-foreground/60">{{ $member->role }}</div></div><span class="rounded-full bg-foreground/5 px-2 py-1 text-[10px] font-semibold">{{ $member->status?->value }}</span></div><div class="mt-3 text-xs text-foreground/50">{{ $member->division?->name }} · {{ $member->tier?->label() }}</div></div>
            @empty
                <div class="col-span-full rounded-xl border border-dashed p-8 text-center"><h3 class="font-semibold">{{ __('Your workforce is ready to be assembled.') }}</h3><p class="text-sm text-foreground/60">{{ __('Add an Operations Manager or choose another real staff role.') }}</p><x-button class="mt-3" href="{{ route('dashboard.user.titan-workforce.create') }}">{{ __('Add Staff Member') }}</x-button></div>
            @endforelse
        </div>
    </div>
</div>
@endsection
