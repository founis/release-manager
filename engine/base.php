<?php
/* The small base the questionnaires stand on, in this folder alone: settings, a database file, mail and
   outgoing requests. The database and the clients' files are kept outside the public folder, in ../app-data. */
if (!defined('CGF_APP')) exit;
define('ABSPATH', __DIR__ . '/');
define('MINUTE_IN_SECONDS', 60); define('HOUR_IN_SECONDS', 3600); define('DAY_IN_SECONDS', 86400);
if (!defined('CGF_DATA')) define('CGF_DATA', dirname(__DIR__, 2) . '/app-data');
const CGF_SITE = 'https://cyberguard.co.il';
const CGF_HOME = 'https://app.cyberguard.co.il';
const CGF_SCHEMA = [
	'CREATE TABLE IF NOT EXISTS cgf_entries (id INTEGER PRIMARY KEY AUTOINCREMENT, form TEXT NOT NULL, created TEXT NOT NULL, status TEXT NOT NULL DEFAULT \'new\', name TEXT NOT NULL DEFAULT \'\', phone TEXT NOT NULL DEFAULT \'\', email TEXT NOT NULL DEFAULT \'\', data TEXT NOT NULL, files TEXT NOT NULL, mailed TEXT NOT NULL DEFAULT \'\', cloud INTEGER NOT NULL DEFAULT 0)',
	'CREATE TABLE IF NOT EXISTS cgf_updates (id INTEGER PRIMARY KEY AUTOINCREMENT, case_id TEXT NOT NULL, who TEXT NOT NULL, kind TEXT NOT NULL DEFAULT \'msg\', body TEXT NOT NULL, at TEXT NOT NULL, seen TEXT)',
	'CREATE TABLE IF NOT EXISTS cgf_sessions (sid TEXT PRIMARY KEY, uid TEXT NOT NULL, at TEXT NOT NULL, db INTEGER NOT NULL DEFAULT 0)',
	'CREATE TABLE IF NOT EXISTS options (name TEXT PRIMARY KEY, value TEXT NOT NULL)',
	'CREATE TABLE IF NOT EXISTS transients (name TEXT PRIMARY KEY, value TEXT NOT NULL, exp INTEGER NOT NULL)',
];

class CGF_DB {
	public $prefix = '';
	public $insert_id = 0;
	public $last_error = '';
	private $db;
	function __construct($file) {
		$this->db = new PDO('sqlite:' . $file, null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_TIMEOUT => 8]);
		$this->db->exec('PRAGMA journal_mode=WAL');
		foreach (CGF_SCHEMA as $q) $this->db->exec($q);
	}
	function run($q, $v = []) {
		try { $s = $this->db->prepare($q); $s->execute($v); $this->last_error = ''; return $s; }
		catch (PDOException $e) { $this->last_error = $e->getMessage(); error_log('cgf db: ' . $this->last_error); return false; }
	}
	function prepare($q, ...$a) {
		if (count($a) === 1 && is_array($a[0])) $a = $a[0];
		return preg_replace_callback('/%([sd])/', function ($m) use (&$a) { $v = array_shift($a); return $m[1] === 'd' ? (string) (int) $v : $this->db->quote((string) $v); }, $q);
	}
	function query($q) { $s = $this->run($q); return $s ? $s->rowCount() : false; }
	function get_results($q) { $s = $this->run($q); return $s ? $s->fetchAll(PDO::FETCH_OBJ) : []; }
	function get_row($q) { return $this->get_results($q)[0] ?? null; }
	function get_col($q) { $s = $this->run($q); return $s ? $s->fetchAll(PDO::FETCH_COLUMN) : []; }
	function get_var($q) { return $this->get_col($q)[0] ?? null; }
	private function put($verb, $t, $d) {
		$s = $this->run("$verb INTO $t (" . implode(',', array_keys($d)) . ') VALUES (' . implode(',', array_fill(0, count($d), '?')) . ')', array_values($d));
		if ($s) $this->insert_id = (int) $this->db->lastInsertId();
		return $s ? 1 : false;
	}
	function insert($t, $d) { return $this->put('INSERT', $t, $d); }
	function replace($t, $d) { return $this->put('REPLACE', $t, $d); }
	function update($t, $d, $w) {
		$s = $this->run("UPDATE $t SET " . implode(',', array_map(fn($k) => "$k=?", array_keys($d))) . ' WHERE ' . implode(' AND ', array_map(fn($k) => "$k=?", array_keys($w))), array_merge(array_values($d), array_values($w)));
		return $s ? $s->rowCount() : false;
	}
}
if (!is_dir(CGF_DATA)) mkdir(CGF_DATA, 0700, true);
$wpdb = $GLOBALS['wpdb'] = new CGF_DB(CGF_DATA . '/data.sqlite');

// ---------- settings and short-lived values ----------
function get_option($k, $def = false) { global $wpdb; $s = $wpdb->run('SELECT value FROM options WHERE name=?', [$k]); $v = $s ? $s->fetchColumn() : false; return $v === false ? $def : json_decode($v, true); }
function update_option($k, $v, $x = null) { global $wpdb; return (bool) $wpdb->replace('options', ['name' => $k, 'value' => json_encode($v, JSON_UNESCAPED_UNICODE)]); }
function get_transient($k) { global $wpdb; $s = $wpdb->run('SELECT value FROM transients WHERE name=? AND exp>?', [$k, time()]); $v = $s ? $s->fetchColumn() : false; return $v === false ? false : json_decode($v, true); }
function set_transient($k, $v, $t = 3600) { global $wpdb; return (bool) $wpdb->replace('transients', ['name' => $k, 'value' => json_encode($v, JSON_UNESCAPED_UNICODE), 'exp' => time() + $t]); }
function delete_transient($k) { global $wpdb; $wpdb->run('DELETE FROM transients WHERE name=?', [$k]); }
function wp_salt() { static $s = null; if ($s === null && !($s = get_option('salt'))) update_option('salt', $s = bin2hex(random_bytes(32))); return $s; }

// ---------- actions ----------
$GLOBALS['cgf_hooks'] = [];
function add_action($h, $f, $p = 10) { $GLOBALS['cgf_hooks'][$h][] = $f; }
function cgf_do($h) { foreach ($GLOBALS['cgf_hooks'][$h] ?? [] as $f) $f(); }

// ---------- text ----------
function esc_html($s) { return htmlspecialchars((string) $s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'); }
function esc_attr($s) { return esc_html($s); }
function esc_url($s) { return preg_match('#^(https?://|/|mailto:|tel:)#i', (string) $s) ? esc_html(str_replace([' ', '"', "'", '<', '>'], ['%20', '', '', '', ''], $s)) : ''; }
function wp_json_encode($v, $f = 0) { return json_encode($v, $f); }
function sanitize_textarea_field($s) { $s = mb_scrub((string) $s, 'UTF-8'); $s = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/', '', str_replace("\r\n", "\n", $s)); return trim(preg_replace('/<\/?[a-z!][^>]*>/i', '', $s)); }
function sanitize_text_field($s) { return trim(preg_replace('/\s+/u', ' ', sanitize_textarea_field($s))); }
function sanitize_key($s) { return preg_replace('/[^a-z0-9_\-]/', '', strtolower((string) $s)); }
function is_email($s) { return filter_var((string) $s, FILTER_VALIDATE_EMAIL); }
function wp_unslash($v) { return $v; }
function trailingslashit($s) { return rtrim($s, '/') . '/'; }
function get_temp_dir() { return sys_get_temp_dir() . '/'; }
function size_format($n) { return $n >= 1048576 ? round($n / 1048576, 1) . 'MB' : max(1, round($n / 1024)) . 'KB'; }
function wp_date($f, $t = null, $z = null) { return (new DateTime('@' . ($t ?? time())))->setTimezone(new DateTimeZone('Asia/Jerusalem'))->format($f); }
function get_date_from_gmt($s, $f = 'Y-m-d H:i:s') { return wp_date($f, strtotime($s . ' UTC')); }

// ---------- answers ----------
function status_header($c) { http_response_code($c); }
function nocache_headers() { header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0'); }
function cgf_json($d, $c = 200) { http_response_code($c); nocache_headers(); header('Content-Type: application/json; charset=utf-8'); echo json_encode($d, JSON_UNESCAPED_UNICODE); exit; }
function wp_send_json_error($d, $c = 400) { cgf_json(['success' => false, 'data' => $d], $c); }
function wp_send_json_success($d) { cgf_json(['success' => true, 'data' => $d]); }
function wp_redirect($u) { header('Location: ' . $u, true, 302); }
function home_url($p = '') { return CGF_SITE . $p; }
function admin_url($p = '') { return CGF_HOME . '/'; }

// ---------- files, requests, mail ----------
function wp_upload_dir() { return ['basedir' => CGF_DATA]; }
function wp_mkdir_p($d) { return is_dir($d) || mkdir($d, 0700, true); }
class WP_Error { public $m; function __construct($m) { $this->m = $m; } function get_error_message() { return $this->m; } }
function is_wp_error($x) { return $x instanceof WP_Error; }
function cgf_http($m, $u, $a) {
	if (isset($GLOBALS['cgf_http_test'])) return $GLOBALS['cgf_http_test']($u, $a);
	$c = curl_init($u); $h = []; foreach ($a['headers'] ?? [] as $k => $v) $h[] = "$k: $v";
	curl_setopt_array($c, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => $a['timeout'] ?? 10, CURLOPT_CONNECTTIMEOUT => 6, CURLOPT_HTTPHEADER => $h, CURLOPT_PROTOCOLS => CURLPROTO_HTTPS, CURLOPT_USERAGENT => 'CyberGuard app'] + ($m === 'POST' ? [CURLOPT_POST => true, CURLOPT_POSTFIELDS => (string) ($a['body'] ?? '')] : []));
	$b = curl_exec($c); $e = curl_error($c); $s = (int) curl_getinfo($c, CURLINFO_RESPONSE_CODE); curl_close($c);
	return $b === false ? new WP_Error($e) : ['response' => ['code' => $s], 'body' => $b];
}
function wp_remote_get($u, $a = []) { return cgf_http('GET', $u, $a); }
function wp_remote_post($u, $a = []) { return cgf_http('POST', $u, $a); }
function wp_remote_retrieve_response_code($r) { return is_array($r) ? $r['response']['code'] : 0; }
function wp_remote_retrieve_body($r) { return is_array($r) ? $r['body'] : ''; }
function wp_mail($to, $sub, $html, $hd = [], $att = []) {
	if (isset($GLOBALS['cgf_mail_test'])) return $GLOBALS['cgf_mail_test']($to, $sub, $html, $att);
	require_once __DIR__ . '/lib/Exception.php'; require_once __DIR__ . '/lib/PHPMailer.php';
	$m = new PHPMailer\PHPMailer\PHPMailer(true);
	try {
		$m->CharSet = 'UTF-8'; $m->Encoding = 'base64'; $m->isMail(); $m->XMailer = ' ';
		$m->setFrom('info@cyberguard.co.il', 'CyberGuard'); $m->Sender = 'info@cyberguard.co.il'; $m->Hostname = 'cyberguard.co.il';
		foreach ((array) $to as $x) $m->addAddress($x);
		foreach ((array) $hd as $x) if (stripos($x, 'reply-to:') === 0) $m->addReplyTo(trim(substr($x, 9)));
		$m->Subject = $sub; $m->isHTML(true); $m->Body = $html; $m->AltBody = trim(html_entity_decode(strip_tags(preg_replace('/<(br|\/p|\/div|\/tr)[^>]*>/i', "\n", $html)), ENT_QUOTES, 'UTF-8'));
		foreach ((array) $att as $x) $m->addAttachment($x);
		return $m->send();
	} catch (\Throwable $e) { error_log('cgf mail: ' . $e->getMessage()); return false; }
}
/* A filled questionnaire enters the clients' system the same way the site's own forms do */
function rmif_send(array $p) {
	$s = get_option('rmif_settings'); if (!is_array($s) || empty($s['url']) || empty($s['anon']) || empty($s['key'])) return false;
	$r = wp_remote_post(rtrim($s['url'], '/') . '/rest/v1/rpc/inbox_add', ['timeout' => 6, 'headers' => ['apikey' => $s['anon'], 'Authorization' => 'Bearer ' . $s['anon'], 'Content-Type' => 'application/json'], 'body' => json_encode(['p_key' => $s['key'], 'p_source' => 'site', 'p_payload' => $p], JSON_UNESCAPED_UNICODE)]);
	$c = wp_remote_retrieve_response_code($r); return $c >= 200 && $c < 300;
}
