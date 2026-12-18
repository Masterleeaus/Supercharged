@extends('panel.layout.app', ['disable_tblr' => true, 'layout_wide' => true])
@section('title', __('Workforce Performance'))
@section('titlebar_subtitle', __('Persistent work outcomes, review quality and organisational maturity evidence.'))
@section('titlebar_actions') @include('titan-ai-workforce::components.titlebar-actions') @endsection
@section('content')
@php $performanceRows = collect(data_get($performance, 'members', [])); @endphp
<div class="px-5 py-8 space-y-8">
    <div class="grid gap-4 md:grid-cols-4">
        @foreach([['Completed',$stats['completed']],['Open',$stats['open']],['Under review',$stats['review']],['Exceptions',$stats['exceptions']]] as [$label,$value])
            <div class="rounded-xl border bg-card p-5"><div class="text-xs uppercase text-foreground/45">{{ __($label) }}</div><div class="mt-2 text-3xl font-semibold">{{ $value }}</div></div>
        @endforeach
    </div>
    <section class="rounded-xl border bg-card p-6">
        <div class="flex items-start justify-between gap-4"><div><h2 class="m-0 text-xl font-semibold">{{ __('Staff performance') }}</h2><p class="mt-1 text-sm text-foreground/60">{{ __('Maturity is evidence-based organisational experience only. It never grants or raises Titan Autonomy.') }}</p></div><x-button variant="outline" href="{{ route('dashboard.user.titan-workforce.control-room') }}">{{ __('Open Control Room') }}</x-button></div>
        <div class="mt-5 overflow-x-auto"><table class="w-full text-sm"><thead class="bg-foreground/[.03] text-left text-xs uppercase text-foreground/50"><tr><th class="p-3">{{ __('Staff') }}</th><th class="p-3">{{ __('Maturity') }}</th><th class="p-3">{{ __('Completed') }}</th><th class="p-3">{{ __('Manager acceptance') }}</th><th class="p-3">{{ __('Downstream acceptance') }}</th><th class="p-3">{{ __('Assurance calibration') }}</th><th class="p-3">{{ __('Revisions') }}</th></tr></thead><tbody>
        @forelse($performanceRows as $row)<tr class="border-t"><td class="p-3"><div class="font-medium">{{ $row['name'] }}</div><div class="text-xs text-foreground/45">{{ $row['role'] }} · {{ $row['division'] }}</div></td><td class="p-3"><span class="rounded-full bg-foreground/5 px-2 py-1 text-[10px] font-semibold">{{ data_get($row,'maturity.current') }}</span>@if(data_get($row,'maturity.eligible'))<div class="mt-1 text-xs text-foreground/50">{{ __('Eligible for') }} {{ data_get($row,'maturity.recommended') }}</div>@endif</td><td class="p-3">{{ $row['completed_tasks'] }}</td><td class="p-3">{{ number_format($row['manager_acceptance_rate']*100,1) }}%</td><td class="p-3">@if(($row['downstream_sample_size'] ?? 0)>0){{ number_format($row['downstream_acceptance_rate']*100,1) }}%@else<span class="text-foreground/40">—</span>@endif</td><td class="p-3">@if($row['assurance_calibration']>0){{ number_format($row['assurance_calibration']*100,1) }}%@else<span class="text-foreground/40">{{ __('Awaiting calibrated evidence') }}</span>@endif</td><td class="p-3">{{ $row['revisions'] }}</td></tr>
        @empty<tr><td colspan="7" class="p-8 text-center text-foreground/55">{{ __('No active staff performance records yet.') }}</td></tr>@endforelse
        </tbody></table></div>
    </section>
</div>
@endsection
