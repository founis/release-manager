<?php
if (!defined('ABSPATH')) exit;
function cgf_table(){ global $wpdb; return 'cgf_entries'; }
function cgf_path(){
	$d=wp_upload_dir(null,false)['basedir'].'/'.get_option('cgf_dir');
	if(!is_dir($d)){ wp_mkdir_p($d); }
	if(!file_exists("$d/.htaccess")){ @file_put_contents("$d/.htaccess","Require all denied\n"); @file_put_contents("$d/index.html",''); }
	return $d;
}
/* הקבצים נשמרים מוצפנים. המפתח במסד הנתונים, כך שקובץ לבדו חסר ערך */
function cgf_put($bytes){ $n=random_bytes(SODIUM_CRYPTO_SECRETBOX_NONCEBYTES); $id=bin2hex(random_bytes(16));
	$ok=file_put_contents(cgf_path()."/$id.enc",$n.sodium_crypto_secretbox($bytes,$n,base64_decode(get_option('cgf_key')))); return $ok?$id:false; }
function cgf_get($id){ if(!preg_match('/^[a-f0-9]{32}$/',$id)) return false; $p=cgf_path()."/$id.enc"; if(!is_file($p)) return false; $b=file_get_contents($p); $l=SODIUM_CRYPTO_SECRETBOX_NONCEBYTES;
	return sodium_crypto_secretbox_open(substr($b,$l),substr($b,0,$l),base64_decode(get_option('cgf_key'))); }
function cgf_unlink($files){ foreach($files as $x) if(preg_match('/^[a-f0-9]{32}$/',$x['id'])) @unlink(cgf_path()."/{$x['id']}.enc"); }
function cgf_entry($id){ global $wpdb; $r=$wpdb->get_row($wpdb->prepare("SELECT * FROM ".cgf_table()." WHERE id=%d",$id)); if(!$r) return null; $r->data=json_decode($r->data,true)?:[]; $r->files=json_decode($r->files,true)?:[]; return $r; }
add_action('cgf_daily',function(){ $d=(int)get_option('cgf_days'); if($d<30) return; global $wpdb;
	foreach($wpdb->get_results($wpdb->prepare("SELECT id,files FROM ".cgf_table()." WHERE files<>'[]' AND created<%s",gmdate('Y-m-d H:i:s',time()-$d*DAY_IN_SECONDS))) as $r){ cgf_unlink(json_decode($r->files,true)?:[]); $wpdb->update(cgf_table(),['files'=>'[]'],['id'=>$r->id]); } });
