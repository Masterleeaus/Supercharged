<?php
// Test-only WP-CLI entry point; never installed with the plugin.
function tzfd_pilot_assert( $ok, $message ) {
    if ( ! $ok ) { WP_CLI::error( $message ); }
}
$slug = 'titan-zero-scheduling-enquiries-manager';
$main = $slug . '/' . $slug . '.php';
tzfd_pilot_assert( in_array( $main, get_option( 'active_plugins', array() ), true ), 'Exact ZIP plugin not active.' );
tzfd_pilot_assert( shortcode_exists( 'tzsem_enquiry_form' ), 'Installed public enquiry route is unavailable.' );
$root = WP_PLUGIN_DIR . '/' . $slug;
require_once $root . '/includes/class-tzsem-tables.php';
require_once $root . '/includes/class-tzsem-connected-booking.php';
tzfd_pilot_assert( str_starts_with( (new ReflectionClass( 'TZSEM_Connected_Booking' ))->getFileName(), $root . '/' ), 'Connector not loaded from installed ZIP.' );

$loop = getenv( 'TZFD_PILOT_LOOPBACK' );
tzfd_pilot_assert( is_string( $loop ) && preg_match( '~^http://127\\.0\\.0\\.1:[1-9][0-9]{0,4}/api/tzfd/v1/bookings$~D', $loop ), 'Unsafe disposable relay destination.' );
$canonical = 'https://titanzero.pro/api/tzfd/v1/bookings';
$count = 0;
add_filter( 'pre_http_request', function ( $pre, $args, $url ) use ( $canonical, $loop, &$count ) {
    if ( $url === $loop ) { return $pre; } // Only the actual local HTTP client is allowed to continue.
    if ( $url !== $canonical || 'POST' !== $args['method'] || 0 !== $args['redirection'] || true !== $args['sslverify'] || ++$count !== 1 ) {
        return new WP_Error( 'pilot_egress_denied', 'Disposable test denies this request.' );
    }
    return wp_remote_post( $loop, array(
        'body' => $args['body'], 'headers' => $args['headers'], 'timeout' => 5,
        'redirection' => 0, 'limit_response_size' => 8192,
    ) );
}, PHP_INT_MIN, 3 );

$site = '11111111-1111-4111-8111-111111111111';
$co = '22222222-2222-4222-8222-222222222222';
update_option( TZSEM_AI_Pairing::SITE_OPTION, $site, false );
update_option( TZSEM_Central_Tenant::OPTION, array( 'v' => 1, 'site_id' => $site,
    'company_uuid' => $co, 'expires_at' => time() + 3600, 'operations' => array( 'hosted.request' ) ), false );
update_option( TZSEM_Central_Tenant::SECRET_OPTION, bin2hex( random_bytes( 32 ) ), false );
global $wpdb;
$table = $wpdb->prefix . TZSEM_Tables::BOOKINGS;
$count_rows = static function () use ( $wpdb, $table ) {
    $value = $wpdb->get_var( $wpdb->prepare( 'SELECT COUNT(*) FROM %i', $table ) );
    tzfd_pilot_assert( null !== $value, 'Installed booking table unavailable.' );
    return (int) $value;
};
$before = $count_rows();
$result = TZSEM_Connected_Booking::submit( array(
    'local_company_id' => 1, 'company_uuid' => $co, 'calendar_id' => '33333333-3333-4333-8333-333333333333',
    'field' => 'fieldname1', 'services' => array( 'service-a' => '44444444-4444-4444-8444-444444444444' ),
    'name_field' => 'fieldname2', 'timezone' => 'UTC',
), 7, 1, array( 'apps' => array( array( 'field' => 'fieldname1', 'sid' => 'service-a', 'quant' => 1,
    'date' => '2027-02-06', 'slot' => '10:00/11:00' ) ), 'fieldname2' => 'Synthetic customer' ), 'wire@example.test' );
tzfd_pilot_assert( 1 === $count && array( 'status' => 'unconfirmed' ) === $result, 'Expected one unconfirmed installed connector request.' );
tzfd_pilot_assert( $before === $count_rows(), 'Unexpected local booking write.' );
WP_CLI::success( 'Installed booking connector used WordPress HTTP transport; unconfirmed, zero local booking rows.' );
