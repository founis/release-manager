<?php
if (!defined('ABSPATH')) exit;
/* כל שאלון נכנס גם למנהל השחרורים (manage.cyberguard.co.il), דרך הרכיב rm-inbox-feed שכבר מחזיק את החיבור.
   תעודת הזהות והקבצים לא נשלחים: הם נשארים כאן מוצפנים, ונפתחים מהמערכת בקישור. */
/* כשממלאים שאלון בשם הלקוח, נכנסים לפעמים הטלפון והמייל של העסק. לפיהם המערכת הייתה מחברת לקוחות שונים לתיק אחד, אז הם לא נשלחים */
function cgf_own($v){ $v=strtolower(trim((string)$v)); if($v==='') return true;
	if(strpos($v,'@')!==false) return in_array($v,array_merge(['info@cyberguard.co.il'],array_map('trim',explode(',',strtolower((string)get_option('cgf_to'))))),true);
	$p=preg_replace(['/\D/','/^972/'],['','0'],$v); return in_array($p,['0523001030','0523670460'],true); }
function cgf_cloud_entry($e,$cut=4000){
	$F=cgf_forms()[$e->form]; $d=$e->data; $s=function($k) use($d){ return cgf_show($d[$k]??''); }; $A=[];
	foreach($F['steps'] as $st) foreach($st[2] as $f){ if($f[2]==='file') continue; $v=$f[0]==='id_number'?($s('id_number')!==''?'שמור באתר':''):cgf_fdate($f,$s($f[0])); $A[]=[$st[0],$f[1],mb_substr($v,0,$cut)]; }
	$ph=array_values(array_filter([$s('alt_phone'),$s('phone'),$s('open_phone')],function($v){ return !cgf_own($v); })); $em=$s('email');
	$plat=['whatsapp'=>'וואטסאפ','tiktok'=>'טיקטוק','google'=>$s('platform')==='ערוץ YouTube בלבד'?'יוטיוב':'גוגל'][$e->form]??$s('platform');
	return ['v'=>1,'site'=>'cyberguard','kind'=>'questionnaire','entry'=>(int)$e->id,'slug'=>$e->form,'form'=>'שאלון: '.$F['title'],'at'=>gmdate('c',strtotime($e->created.' UTC')),
		'name'=>mb_substr($s('name'),0,80),'phone'=>mb_substr($ph[0]??'',0,40),'phones'=>$ph,'email'=>cgf_own($em)?'':mb_substr($em,0,120),
		'platform'=>mb_substr($plat,0,120),'problem'=>mb_substr($F['title'],0,200),'message'=>mb_substr($s('story'),0,500),'details'=>[],'track'=>(object)[],'page'=>'','files'=>count($e->files),'answers'=>$A];
}
function cgf_cloud($e){
	global $wpdb; if(!$e||!isset(cgf_forms()[$e->form])||!function_exists('rmif_send')) return false; $ok=false;
	try{ foreach([4000,1200,400,150] as $cut){ $p=cgf_cloud_entry($e,$cut); if(strlen(wp_json_encode($p,JSON_UNESCAPED_UNICODE))<14500) break; } $ok=(bool)rmif_send($p); }catch(\Throwable $x){ $ok=false; }
	$wpdb->update(cgf_table(),['cloud'=>$ok?1:0],['id'=>$e->id]); return $ok;
}
/* מה שלא נכנס (האינטרנט נפל, השרת לא ענה) נשלח שוב כל שעה, עד שבועיים */
add_action('cgf_hourly',function(){ global $wpdb; foreach($wpdb->get_col($wpdb->prepare("SELECT id FROM ".cgf_table()." WHERE cloud=0 AND created>%s ORDER BY id LIMIT 20",gmdate('Y-m-d H:i:s',time()-14*DAY_IN_SECONDS))) as $id) if(!cgf_cloud(cgf_entry($id))) break; });
