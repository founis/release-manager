<?php
/* The client questionnaires at app.cyberguard.co.il/form/<name>/. The forms themselves, the answers and
   the files belong to the WordPress plugin "CyberGuard Forms" on cyberguard.co.il, in the same hosting
   space: this file only opens them under this address. */
$root = dirname(__DIR__, 2) . '/httpdocs';
$path = trim((string) parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH), '/');
if (preg_match('#^form/assets/([a-z0-9-]+\.(css|js|woff2))$#i', $path, $m)) {
	$f = $root . '/wp-content/plugins/cyberguard-forms/assets/' . $m[1];
	if (!is_file($f)) { http_response_code(404); exit; }
	header('Content-Type: ' . ['css' => 'text/css; charset=utf-8', 'js' => 'text/javascript; charset=utf-8', 'woff2' => 'font/woff2'][strtolower($m[2])]);
	header('Cache-Control: public, max-age=604800');
	header('X-Content-Type-Options: nosniff');
	readfile($f);
	exit;
}
if (!preg_match('#^form/(api/)?[a-z-]+$#', $path) || !is_file($root . '/wp-load.php')) { http_response_code(404); header('Content-Type: text/html; charset=utf-8'); exit('<!DOCTYPE html><html lang="he" dir="rtl"><meta charset="utf-8"><title>CyberGuard</title><p style="font:18px Arial;padding:24px">השאלון לא נמצא. אפשר להתקשר אלינו: 052-3001030</p></html>'); }
define('CGF_APP', true);
define('DONOTCACHEPAGE', true);
$_SERVER['HTTP_HOST'] = $_SERVER['SERVER_NAME'] = 'cyberguard.co.il';
require $root . '/wp-load.php';
http_response_code(404); // the plugin answers and stops; getting here means there is no such form
