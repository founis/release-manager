<?php
if (!defined('ABSPATH')) exit;
/* הטפסים יושבים ב-app.cyberguard.co.il (אפשרות cgf_app). שם קובץ form/index.php טוען את וורדפרס ומגדיר CGF_APP. הכתובות הישנות באתר מפנות לשם */
function cgf_home($q=''){ $a=(string)get_option('cgf_app'); return $a!==''?rtrim($a,'/').'/'.$q:admin_url('admin.php?page=cyberguard-forms'); }
function cgf_link($slug){ $a=(string)get_option('cgf_app'); return ($a!==''?rtrim($a,'/'):home_url()).'/form/'.$slug.'/'; }
add_action('init',function(){
	$p=trim(rawurldecode(substr((string)parse_url($_SERVER['REQUEST_URI']??'',PHP_URL_PATH),strlen((string)parse_url(home_url(),PHP_URL_PATH)))),'/');
	if($p==='forms'){ wp_redirect(cgf_home()); exit; }
	if(defined('CGF_APP')&&strpos($p,'form/api/')===0) cgf_api(substr($p,9));
	if(defined('CGF_APP')&&$p==='form/send'){ if(($_SERVER['REQUEST_METHOD']??'')!=='POST'){ status_header(405); exit; } nocache_headers(); cgf_receive(); exit; }
	if(preg_match('#^form/([a-z-]+)$#',$p,$m)&&isset(cgf_forms()[$m[1]])){ if(!defined('CGF_APP')&&get_option('cgf_app')){ nocache_headers(); header('Location: '.cgf_link($m[1]),true,302); exit; } cgf_page($m[1]); }
},99);
function cgf_bytes($v){ $n=(float)$v; $u=strtolower(substr(trim($v),-1)); return (int)($n*(['k'=>1024,'m'=>1048576,'g'=>1073741824][$u]??1)); }
function cgf_page($slug){
	if(!defined('DONOTCACHEPAGE')) define('DONOTCACHEPAGE',true);
	nocache_headers(); header('X-Robots-Tag: noindex, nofollow'); header('Referrer-Policy: same-origin'); header('X-Frame-Options: SAMEORIGIN'); header('Content-Type: text/html; charset=utf-8'); status_header(200);
	$F=cgf_forms()[$slug]; $pm=cgf_bytes(ini_get('post_max_size'))?:PHP_INT_MAX; $a=defined('CGF_APP')?'/form/assets/':CGF_URL.'assets/';
	$cfg=['slug'=>$slug,'steps'=>$F['steps'],'ajax'=>defined('CGF_APP')?'/form/send':admin_url('admin-ajax.php'),'privacy'=>home_url('/מדיניות-פרטיות/'),'max'=>min(CGF_MAXFILE,cgf_bytes(ini_get('upload_max_filesize'))?:CGF_MAXFILE),'total'=>min($pm-200000,41943040),'n'=>min(CGF_MAXN,(int)ini_get('max_file_uploads')?:5)];
	?><!DOCTYPE html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="#050611">
<title><?php echo esc_html($F['title']); ?> | CyberGuard</title><meta property="og:title" content="<?php echo esc_attr('שאלון CyberGuard: '.$F['title']); ?>"><meta property="og:description" content="מילוי פרטים לטיפול בפנייה">
<link rel="icon" href="<?php echo '/icon.png'; ?>"><link rel="stylesheet" href="<?php echo esc_url($a.'form.css?v='.CGF_VER); ?>"></head><body>
<header><div class="in"><div class="top"><a class="logo" href="<?php echo esc_url(home_url('/')); ?>"><img src="<?php echo '/logo.png'; ?>" alt="" onerror="this.remove()">CyberGuard</a><a class="tel" href="tel:0523001030" dir="ltr">052-3001030</a></div>
<h1><?php echo esc_html($F['title']); ?></h1><p><?php echo esc_html($F['intro']); ?></p></div></header>
<main><form class="box" id="form" novalidate></form><noscript><p class="box">כדי למלא את השאלון צריך להפעיל JavaScript בדפדפן, או להתקשר אלינו: 052-3001030</p></noscript>
<p class="sec" id="sec">אין לכתוב סיסמאות בשאלון. משהו לא ברור? אנחנו פה לעזור: <a href="tel:0523001030" dir="ltr">052-3001030</a></p></main>
<script>window.CGF=<?php echo wp_json_encode($cfg,JSON_UNESCAPED_UNICODE|JSON_HEX_TAG); ?></script><script src="<?php echo esc_url($a.'form.js?v='.CGF_VER); ?>"></script></body></html><?php exit;
}
function cgf_fail($m,$c=400){ wp_send_json_error(['msg'=>$m],$c); }
function cgf_receive(){
	if(empty($_POST)) cgf_fail('הקבצים גדולים מדי. נסו לצרף פחות קבצים.',413);
	$slug=sanitize_key($_POST['form']??''); if(!isset(cgf_forms()[$slug])) cgf_fail('השאלון לא נמצא.',404);
	if(!empty($_POST['company_site'])||(int)($_POST['t']??0)<4) cgf_fail('השליחה נחסמה. נסו שוב בעוד כמה שניות.');
	$k='cgf_ip_'.md5(($_SERVER['REMOTE_ADDR']??'').wp_salt()); $c=(int)get_transient($k); if($c>=12) cgf_fail('נשלחו יותר מדי שאלונים. נסו שוב בעוד שעה, או התקשרו 052-3001030.',429);
	$in=json_decode(wp_unslash($_POST['data']??''),true); if(!is_array($in)) cgf_fail('הנתונים לא התקבלו. נסו שוב.');
	if(empty($_POST['ok'])) cgf_fail('צריך לאשר את מדיניות הפרטיות.');
	$data=[]; $up=[]; $types=['image/jpeg'=>'jpg','image/png'=>'png','image/webp'=>'webp','image/gif'=>'gif','image/heic'=>'heic','image/heif'=>'heif','application/pdf'=>'pdf'];
	foreach(cgf_fields($slug) as $f){ [$id,$q,$t,$req,$x]=$f;
		if($t==='file'){ $g=$_FILES[$id]??null; $n=$g&&is_array($g['name'])?count($g['name']):0; if($req&&!$n) cgf_fail("חסר קובץ: $q"); if($n>CGF_MAXN) cgf_fail("אפשר לצרף עד 5 קבצים: $q");
			for($i=0;$i<$n;$i++){ if($g['error'][$i]||!is_uploaded_file($g['tmp_name'][$i])||$g['size'][$i]>CGF_MAXFILE) cgf_fail("הקובץ לא עלה, או שהוא גדול מ-10MB: $q");
				$m=(new finfo(FILEINFO_MIME_TYPE))->file($g['tmp_name'][$i]); if(!isset($types[$m])) cgf_fail("אפשר לצרף רק תמונה או PDF: $q");
				$up[]=['field'=>$id,'name'=>mb_substr(sanitize_text_field($g['name'][$i]),0,120)?:'file','ext'=>$types[$m],'mime'=>$m,'size'=>(int)$g['size'][$i],'tmp'=>$g['tmp_name'][$i]]; } continue; }
		$v=$in[$id]??''; 
		if($t==='check'||$t==='radio'){ $v=array_values(array_intersect($x['o'],array_map('strval',(array)$v))); if($t==='radio') $v=array_slice($v,0,1); if($req&&!$v) cgf_fail("חסרה תשובה: $q");
			$o=mb_substr(sanitize_text_field((string)($in[$id.'_other']??'')),0,500); if(in_array('אחר',$v,true)&&$o!=='') $v[array_search('אחר',$v,true)]='אחר: '.$o; $data[$id]=$v; continue; }
		$v=is_scalar($v)?mb_substr($t==='area'?sanitize_textarea_field((string)$v):sanitize_text_field((string)$v),0,8000):''; if($req&&$v==='') cgf_fail("חסרה תשובה: $q");
		if($t==='email'&&$v!==''&&!is_email($v)) cgf_fail("כתובת המייל לא תקינה: $q"); if($t==='date'&&$v!==''&&!preg_match('/^\d{4}-\d\d-\d\d$/',$v)) cgf_fail("התאריך לא תקין: $q"); $data[$id]=$v; }
	$files=[]; foreach($up as $u){ $id=cgf_put(file_get_contents($u['tmp'])); if(!$id){ cgf_unlink($files); cgf_fail('שמירת הקבצים נכשלה. נסו שוב, או התקשרו 052-3001030.',500); } unset($u['tmp']); $files[]=['id'=>$id]+$u; }
	global $wpdb; $ok=$wpdb->insert(cgf_table(),['form'=>$slug,'created'=>gmdate('Y-m-d H:i:s'),'status'=>'new','name'=>mb_substr($data['name'],0,190),'phone'=>mb_substr($data['phone']??'',0,60),'email'=>mb_substr($data['email']??'',0,190),'data'=>wp_json_encode($data,JSON_UNESCAPED_UNICODE),'files'=>wp_json_encode($files,JSON_UNESCAPED_UNICODE)]);
	if(!$ok){ cgf_unlink($files); cgf_fail('השמירה נכשלה. נסו שוב, או התקשרו 052-3001030.',500); }
	$id=(int)$wpdb->insert_id; set_transient($k,$c+1,HOUR_IN_SECONDS); try{ cgf_mail(cgf_entry($id)); }catch(\Throwable $e){ $wpdb->update(cgf_table(),['mailed'=>'failed'],['id'=>$id]); }
	cgf_cloud(cgf_entry($id));
	wp_send_json_success(['id'=>$id]);
}
