<?php
/* The client questionnaires at /form/<name>/ and the app's own requests at /form/api/. Everything runs from
   the engine folder here; the answers and the files are kept in ../app-data, outside the public folder. */
$path = trim((string) parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH), '/');
if (preg_match('#^form/assets/([a-z0-9-]+\.(css|js|woff2))$#i', $path, $m)) {
	$f = dirname(__DIR__) . '/engine/assets/' . $m[1];
	if (!is_file($f)) { http_response_code(404); exit; }
	header('Content-Type: ' . ['css' => 'text/css; charset=utf-8', 'js' => 'text/javascript; charset=utf-8', 'woff2' => 'font/woff2'][strtolower($m[2])]);
	header('Cache-Control: public, max-age=604800');
	header('X-Content-Type-Options: nosniff');
	readfile($f);
	exit;
}
if (preg_match('#^form/(api/)?[a-z-]+$#', $path)) {
	define('CGF_APP', true);
	require dirname(__DIR__) . '/engine/start.php';
	register_shutdown_function(function () { if (function_exists('fastcgi_finish_request')) fastcgi_finish_request(); cgf_chores(); });
	cgf_do('init');
}
http_response_code(404);
header('Content-Type: text/html; charset=utf-8');
echo '<!DOCTYPE html><html lang="he" dir="rtl"><meta charset="utf-8"><title>CyberGuard</title><p style="font:18px Arial;padding:24px">השאלון לא נמצא. אפשר להתקשר אלינו: 052-3001030</p></html>';
