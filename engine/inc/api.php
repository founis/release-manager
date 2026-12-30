<?php
if (!defined('ABSPATH')) exit;
/* הגישה לשאלונים ולעדכונים מתוך app.cyberguard.co.il/form/api/...
   אין כאן כניסה נפרדת: כל בקשה מגיעה עם הכניסה של המערכת, והשרת של המערכת (Supabase) הוא שאומר מי זה.
   מותר רק לשניים: לין (לפי טבלת staff) ובעל העסק (מי שהשרת מרשה לו לקרוא את התיקים). */
function cgf_updates_table(){ global $wpdb; return $wpdb->prefix.'cgf_updates'; }
function cgf_api_out($d,$c=200){ status_header($c); nocache_headers(); header('Content-Type: application/json; charset=utf-8'); header('X-Content-Type-Options: nosniff'); echo wp_json_encode($d,JSON_UNESCAPED_UNICODE); exit; }
/* מי שולח את הבקשה: תפקיד, מזהה, מייל, ומספר הכניסה (כל כניסה עם סיסמה היא מספר חדש) */
function cgf_api_user(){
	$no=['who'=>'']; $t=(string)($_SERVER['HTTP_X_CG_TOKEN']??''); if(!preg_match('/^[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+$/',$t)||strlen($t)>4000) return $no;
	$k='cgf_u_'.hash_hmac('sha256',$t,wp_salt()); $r=get_transient($k); if(is_array($r)&&!empty($r['who'])) return $r;
	$ip='cgf_af_'.md5(($_SERVER['REMOTE_ADDR']??'').wp_salt()); $f=(int)get_transient($ip); if($f>30) return $no;
	$s=get_option('rmif_settings'); if(!is_array($s)||empty($s['url'])||empty($s['anon'])) return $no;
	$get=function($p) use($s,$t){ $r=wp_remote_get(rtrim($s['url'],'/').$p,['timeout'=>8,'headers'=>['apikey'=>$s['anon'],'Authorization'=>'Bearer '.$t]]); return is_wp_error($r)||wp_remote_retrieve_response_code($r)!==200?null:json_decode(wp_remote_retrieve_body($r),true); };
	$who=''; $u=$get('/auth/v1/user'); $id=is_array($u)?(string)($u['id']??''):'';
	/* השרת של המערכת אישר את המפתח, אז אפשר לקרוא ממנו את מספר הכניסה */
	$c=json_decode((string)base64_decode(strtr(explode('.',$t)[1],'-_','+/')),true); $sid=is_array($c)?(string)($c['session_id']??''):'';
	if(preg_match('/^[a-f0-9\-]{36}$/',$id)&&preg_match('/^[a-f0-9\-]{36}$/',$sid)){ $st=$get('/rest/v1/staff?select=role&user_id=eq.'.$id); $own=(string)get_option('cgf_owner_uid');
		if(is_array($st)&&!empty($st[0]['role'])) $who=$st[0]['role']==='lin'?'lin':'';
		elseif(is_array($st)&&$own!=='') $who=$own===$id?'owner':'';
		elseif(is_array($st)){ $x=$get('/rest/v1/cases?select=id&limit=1'); if(is_array($x)&&!empty($x[0]['id'])){ $who='owner'; update_option('cgf_owner_uid',$id,false); } } }
	if($who===''){ set_transient($ip,$f+1,10*MINUTE_IN_SECONDS); return $no; }
	$r=['who'=>$who,'uid'=>$id,'sid'=>$sid,'email'=>strtolower((string)($u['email']??''))]; set_transient($k,$r,5*MINUTE_IN_SECONDS); return $r;
}
/* אימות דו־שלבי: אחרי הסיסמה נשלח קוד למייל של החשבון. כניסה שאושרה תקפה 30 יום באותו מכשיר */
function cgf_sess_table(){ global $wpdb; return $wpdb->prefix.'cgf_sessions'; }
function cgf_2fa_ok($u){ global $wpdb; if((string)get_option('cgf_2fa','1')==='0') return true; $T=cgf_sess_table();
	$r=$wpdb->get_row($wpdb->prepare("SELECT * FROM $T WHERE sid=%s AND uid=%s AND at>%s",$u['sid'],$u['uid'],gmdate('Y-m-d H:i:s',time()-30*DAY_IN_SECONDS)));
	if($r&&!$r->db&&(string)get_option('session_key','')!==''){ if(!cgf_2fa_db($u)) cgf_api_out(['error'=>'מסד הנתונים לא ענה. כדאי לנסות שוב בעוד רגע'],503); $wpdb->update($T,['db'=>1],['sid'=>$u['sid']]); } return (bool)$r; }
/* מודיע גם למסד הנתונים שהכניסה אושרה, כדי שגם הוא יסרב לכניסה עם סיסמה בלבד */
function cgf_2fa_db($u){ $k=(string)get_option('session_key',''); $s=get_option('rmif_settings'); if($k===''||!is_array($s)||empty($s['url'])) return false;
	$r=wp_remote_post(rtrim($s['url'],'/').'/rest/v1/rpc/session_ok',['timeout'=>8,'headers'=>['apikey'=>$s['anon'],'Authorization'=>'Bearer '.$s['anon'],'Content-Type'=>'application/json'],'body'=>wp_json_encode(['p_key'=>$k,'p_session'=>$u['sid'],'p_user'=>$u['uid']])]); return !is_wp_error($r)&&wp_remote_retrieve_response_code($r)<300; }
function cgf_2fa_send($u){ $g='cgf_cs_'.$u['uid']; $n=(array)(get_transient($g)?:[]); $n=array_values(array_filter($n,function($t){ return $t>time()-HOUR_IN_SECONDS; }));
	if($n&&end($n)>time()-45) cgf_api_out(['error'=>'קוד נשלח ממש עכשיו. אפשר לבקש קוד נוסף בעוד דקה','wait'=>1],429); if(count($n)>=8) cgf_api_out(['error'=>'נשלחו יותר מדי קודים. כדאי לנסות שוב בעוד שעה'],429);
	if(!is_email($u['email'])) cgf_api_out(['error'=>'לחשבון הזה אין כתובת מייל'],400);
	$c=str_pad((string)random_int(0,999999),6,'0',STR_PAD_LEFT); set_transient('cgf_code_'.$u['sid'],[hash_hmac('sha256',$c.$u['sid'],wp_salt()),time()+600,0],600); $n[]=time(); set_transient($g,$n,HOUR_IN_SECONDS);
	$h='<div style="font-family:Arial,sans-serif;direction:rtl;text-align:right;max-width:480px;margin:auto;color:#15122a;font-size:16px;line-height:1.6"><p>הקוד לכניסה למערכת CyberGuard:</p><p style="font-size:36px;font-weight:bold;letter-spacing:8px;direction:ltr;text-align:right;margin:8px 0">'.$c.'</p><p>הקוד תקף ל-10 דקות. לא ניסית להיכנס? מישהו יודע את הסיסמה שלך, וצריך להחליף אותה.</p></div>';
	if(!wp_mail($u['email'],'קוד הכניסה שלך: '.$c,$h,['Content-Type: text/html; charset=UTF-8'])) cgf_api_out(['error'=>'המייל עם הקוד לא יצא. כדאי לנסות שוב בעוד רגע'],500);
	cgf_api_out(['sent'=>true]); }
function cgf_2fa_check($u,$code){ global $wpdb; $k='cgf_code_'.$u['sid']; $x=get_transient($k); if(!is_array($x)||$x[1]<time()) cgf_api_out(['error'=>'הקוד פג. צריך לבקש קוד חדש'],400);
	$x[2]++; if($x[2]>5){ delete_transient($k); cgf_api_out(['error'=>'יותר מדי ניסיונות. צריך לבקש קוד חדש'],429); } set_transient($k,$x,max(1,$x[1]-time()));
	if(!hash_equals($x[0],hash_hmac('sha256',preg_replace('/\D/','',(string)$code).$u['sid'],wp_salt()))) cgf_api_out(['error'=>'הקוד לא נכון'],400);
	delete_transient($k); $wpdb->replace(cgf_sess_table(),['sid'=>$u['sid'],'uid'=>$u['uid'],'at'=>gmdate('Y-m-d H:i:s'),'db'=>cgf_2fa_db($u)?1:0]); $wpdb->query($wpdb->prepare('DELETE FROM '.cgf_sess_table().' WHERE at<%s',gmdate('Y-m-d H:i:s',time()-60*DAY_IN_SECONDS)));
	cgf_2fa_ok($u); cgf_api_out(['ok'=>true]); }
function cgf_api_entry($e){ $F=cgf_forms()[$e->form]; $A=[];
	foreach($F['steps'] as $st) foreach($st[2] as $f){ if($f[2]==='file') continue; $A[]=[$st[0],$f[1],cgf_fdate($f,cgf_show($e->data[$f[0]]??'')),$f[0]]; }
	$L=[]; foreach(cgf_fields($e->form) as $f) $L[$f[0]]=$f[1]; $X=[];
	foreach($e->files as $n=>$x) $X[]=['n'=>$n,'label'=>$L[$x['field']]??'קובץ','field'=>$x['field'],'name'=>$x['name'],'ext'=>$x['ext'],'size'=>(int)$x['size']];
	return ['id'=>(int)$e->id,'slug'=>$e->form,'title'=>$F['title'],'at'=>gmdate('c',strtotime($e->created.' UTC')),'name'=>$e->name,'phone'=>$e->phone,'email'=>$e->email,'answers'=>$A,'files'=>$X]; }
function cgf_api($p){
	global $wpdb; $me=cgf_api_user(); $who=$me['who']; if($who==='') cgf_api_out(['error'=>'צריך להיכנס מחדש'],401);
	$post=($_SERVER['REQUEST_METHOD']??'')==='POST'; $in=$post?json_decode((string)file_get_contents('php://input'),true):$_GET; if(!is_array($in)) $in=[]; $U=cgf_updates_table();
	$ok=cgf_2fa_ok($me); if($p==='status'&&!$post) cgf_api_out(['ok'=>$ok,'mail'=>preg_replace('/^(.{2}).*(@.*)$/u','$1•••$2',$me['email'])]);
	if($p==='send-code'&&$post) cgf_2fa_send($me); if($p==='check-code'&&$post) cgf_2fa_check($me,$in['code']??'');
	if(!$ok) cgf_api_out(['error'=>'צריך להזין את הקוד שנשלח למייל','code'=>'2fa'],403);
	if(strpos($p,'income')===0){ if($who!=='owner') cgf_api_out(['error'=>'אין הרשאה'],403); cgf_income_api($p,$post,$in); }
	if($p==='entries'&&!$post){ $o=[]; foreach($wpdb->get_results('SELECT id,form,created,name,phone,email,data FROM '.cgf_table().' ORDER BY id DESC LIMIT 1000') as $r){ if(!isset(cgf_forms()[$r->form])) continue; $d=json_decode($r->data,true)?:[]; $o[]=['id'=>(int)$r->id,'slug'=>$r->form,'title'=>cgf_forms()[$r->form]['title'],'at'=>gmdate('c',strtotime($r->created.' UTC')),'name'=>$r->name,'phones'=>array_values(array_filter([$r->phone,$d['alt_phone']??'',$d['open_phone']??''],function($v){ return !cgf_own($v); })),'email'=>cgf_own($r->email)?'':$r->email]; } cgf_api_out($o); }
	if($p==='entry'&&!$post){ $e=cgf_entry((int)($in['id']??0)); if(!$e||!isset(cgf_forms()[$e->form])) cgf_api_out(['error'=>'השאלון לא נמצא'],404); cgf_api_out(cgf_api_entry($e)); }
	if($p==='file'&&!$post){ $e=cgf_entry((int)($in['id']??0)); $n=(int)($in['n']??-1); $x=$e?($e->files[$n]??null):null; $b=$x?cgf_get($x['id']):false; if($b===false) cgf_api_out(['error'=>'הקובץ לא נמצא'],404);
		while(ob_get_level()) ob_end_clean(); nocache_headers(); header('Content-Type: '.$x['mime']); header('X-Content-Type-Options: nosniff'); header('Content-Length: '.strlen($b)); header('Content-Disposition: attachment; filename="'.$x['field'].'_'.($n+1).'.'.$x['ext'].'"'); echo $b; exit; }
	if($p==='updates'&&!$post){ $o=[]; foreach($wpdb->get_results("SELECT * FROM $U ORDER BY id DESC LIMIT 2000") as $r) $o[]=['id'=>(int)$r->id,'case_id'=>$r->case_id,'who'=>$r->who,'kind'=>$r->kind,'body'=>$r->body,'at'=>gmdate('c',strtotime($r->at.' UTC')),'seen'=>$r->seen?gmdate('c',strtotime($r->seen.' UTC')):null]; cgf_api_out($o); }
	if($p==='updates'&&$post){ $c=(string)($in['case_id']??''); $b=trim(sanitize_textarea_field((string)($in['body']??''))); $k=(string)($in['kind']??'msg'); if(!preg_match('/^[A-Za-z0-9_\-]{1,64}$/',$c)||$b===''||mb_strlen($b)>4000||!in_array($k,['msg','ask','doc','status'],true)) cgf_api_out(['error'=>'העדכון ריק או ארוך מדי'],400);
		$at=gmdate('Y-m-d H:i:s'); if(!$wpdb->insert($U,['case_id'=>$c,'who'=>$who,'kind'=>$k,'body'=>$b,'at'=>$at])) cgf_api_out(['error'=>'השמירה נכשלה'],500); $id=(int)$wpdb->insert_id;
		$sent=cgf_api_mail($who,$k,$b,mb_substr(sanitize_text_field((string)($in['name']??'')),0,80),$c);
		cgf_api_out(['id'=>$id,'case_id'=>$c,'who'=>$who,'kind'=>$k,'body'=>$b,'at'=>gmdate('c',strtotime($at.' UTC')),'seen'=>null,'mailed'=>$sent]); }
	if($p==='seen'&&$post){ $c=(string)($in['case_id']??''); if(!preg_match('/^[A-Za-z0-9_\-]{1,64}$/',$c)) cgf_api_out(['error'=>'בקשה לא תקינה'],400); $n=$wpdb->query($wpdb->prepare("UPDATE $U SET seen=%s WHERE case_id=%s AND who<>%s AND seen IS NULL",gmdate('Y-m-d H:i:s'),$c,$who)); cgf_api_out(['ok'=>(int)$n]); }
	cgf_api_out(['error'=>'לא נמצא'],404);
}
/* עדכון של לין מגיע אליו במייל, ועדכון שלו מגיע אליה. במייל רק שם הלקוח והעדכון, בלי מספרים וקבצים */
function cgf_api_mail($who,$k,$b,$name,$c){
	$to=$who==='lin'?get_option('cgf_owner_mail','founis@gmail.com'):get_option('cgf_lin_mail','lin@jorno.co.il'); if(!is_email($to)) return false;
	$from=$who==='lin'?'לין':'שלומי'; $what=$k==='ask'?"$from צריך".($who==='lin'?'ה':'')." ממך משהו":"עדכון מ$from"; $u='https://app.cyberguard.co.il/'.($who==='lin'?'':'lin.html');
	$h='<div style="font-family:Arial,sans-serif;direction:rtl;text-align:right;max-width:560px;margin:auto;color:#15122a"><div style="background:#15122a;color:#fff;padding:18px 22px;border-radius:14px 14px 0 0;font-size:19px;font-weight:bold">'.esc_html($what).($name!==''?': '.esc_html($name):'').'</div><div style="border:1px solid #e3e0ee;border-top:0;border-radius:0 0 14px 14px;padding:22px;font-size:16px;line-height:1.6"><p style="margin:0 0 20px">'.nl2br(esc_html($b)).'</p><a href="'.esc_url($u).'" style="background:#5b35d5;color:#fff;text-decoration:none;padding:11px 20px;border-radius:9px;display:inline-block">פתיחת התיק במערכת</a></div></div>';
	return (bool)wp_mail($to,$what.($name!==''?': '.$name:''),$h,['Content-Type: text/html; charset=UTF-8']);
}
