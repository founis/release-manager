<?php
if (!defined('CGF_APP')) exit;
require __DIR__ . '/base.php';
define('CGF_VER', '2.0.0'); define('CGF_DIR', __DIR__); define('CGF_URL', '/form/');
define('CGF_MAXFILE', 10485760); define('CGF_MAXN', 5); define('CGF_MAILCAP', 9000000); define('CGF_MAILONE', 9000000);
foreach (['forms', 'store', 'mail', 'cloud', 'api', 'income', 'front'] as $f) require __DIR__ . "/inc/$f.php";
/* A copy of the database every day, the last 14 kept. The clients' files are never changed after they are saved */
add_action('cgf_daily', function () {
	global $wpdb; $d = CGF_DATA . '/backup'; wp_mkdir_p($d); $f = $d . '/data-' . gmdate('Y-m-d') . '.sqlite'; if (!is_file($f)) $wpdb->run('VACUUM INTO ' . $wpdb->prepare('%s', $f));
	$all = glob($d . '/data-*.sqlite'); sort($all); foreach (array_slice($all, 0, -14) as $x) unlink($x);
});
/* Once an hour, after an answer was already sent: what did not reach the system is sent again, and the marketing figures are taken */
function cgf_chores() {
	if (get_option('last_hour', 0) > time() - 3600) return; update_option('last_hour', time()); global $wpdb; $wpdb->run('DELETE FROM transients WHERE exp<?', [time()]);
	try { cgf_do('cgf_hourly'); if (get_option('last_day', 0) < time() - 86400) { update_option('last_day', time()); cgf_do('cgf_daily'); } } catch (\Throwable $e) { error_log('cgf chores: ' . $e->getMessage()); }
}
