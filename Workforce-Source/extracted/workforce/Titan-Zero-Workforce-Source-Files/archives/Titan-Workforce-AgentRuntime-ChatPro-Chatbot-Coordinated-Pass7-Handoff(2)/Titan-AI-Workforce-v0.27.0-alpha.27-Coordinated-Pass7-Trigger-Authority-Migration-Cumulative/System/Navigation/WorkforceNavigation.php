<?php

declare(strict_types=1);

namespace App\Extensions\TitanAIWorkforce\System\Navigation;

final class WorkforceNavigation
{
    public static function user(): array
    {
        return [
            self::item(null, 'titan_workforce', 'AI Workforce', 'dashboard.user.titan-workforce.index', 'tabler-users-group', 5, ['dashboard.user.titan-workforce.*'], 'dropdown'),
            self::item('titan_workforce', 'titan_workforce_overview', 'Overview', 'dashboard.user.titan-workforce.index', 'tabler-layout-dashboard', 1, ['dashboard.user.titan-workforce.index']),
            self::item('titan_workforce', 'titan_workforce_team', 'Team', 'dashboard.user.titan-workforce.team', 'tabler-users', 2, ['dashboard.user.titan-workforce.team']),
            self::item('titan_workforce', 'titan_workforce_work', 'Work', 'dashboard.user.titan-workforce.tasks', 'tabler-briefcase', 3, ['dashboard.user.titan-workforce.tasks','dashboard.user.titan-workforce.tasks.*']),
            self::item('titan_workforce', 'titan_workforce_schedule', 'Schedule', 'dashboard.user.titan-workforce.calendar', 'tabler-calendar', 4, ['dashboard.user.titan-workforce.calendar']),
            self::item('titan_workforce', 'titan_workforce_control_room', 'Control Room', 'dashboard.user.titan-workforce.control-room', 'tabler-activity-heartbeat', 5, ['dashboard.user.titan-workforce.control-room']),
            self::item('titan_workforce', 'titan_workforce_performance', 'Performance', 'dashboard.user.titan-workforce.analytics', 'tabler-chart-bar', 6, ['dashboard.user.titan-workforce.analytics']),
            self::item('titan_workforce', 'titan_workforce_add_staff', 'Add Staff Member', 'dashboard.user.titan-workforce.create', 'tabler-user-plus', 7, ['dashboard.user.titan-workforce.create']),
        ];
    }

    private static function item(?string $parentKey, string $key, string $label, string $route, ?string $icon, int $order, array $active, string $type = 'item'): array
    {
        return [
            'parent_key' => $parentKey, 'key' => $key, 'route' => $route, 'route_slug' => null,
            'label' => $label, 'icon' => $icon, 'order' => $order, 'is_active' => true, 'params' => [],
            'type' => $type, 'badge' => null, 'extension' => null, 'active_condition' => $active,
            'show_condition' => true, 'is_admin' => false, 'data-name' => $key,
        ];
    }
}
