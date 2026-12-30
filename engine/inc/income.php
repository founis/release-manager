<?php
if (!defined('ABSPATH')) exit;
/* הכנסות מחשבונית ירוקה (morning) למסך "שיווק". קריאה בלבד: שום דבר לא נכתב ולא משתנה שם.
   מפתח ה-API והמסמכים נשמרים כאן מוצפנים, והמפתח לעולם לא חוזר למסך */
const CGF_OWN_TAX=['308086875','300683737'];
function cgf_seal($s){ $n=random_bytes(SODIUM_CRYPTO_SECRETBOX_NONCEBYTES); return base64_encode($n.sodium_crypto_secretbox($s,$n,base64_decode(get_option('cgf_key')))); }
function cgf_unseal($s){ $b=base64_decode((string)$s,true); $l=SODIUM_CRYPTO_SECRETBOX_NONCEBYTES; return $b&&strlen($b)>$l?sodium_crypto_secretbox_open(substr($b,$l),substr($b,0,$l),base64_decode(get_option('cgf_key'))):false; }
function cgf_income_meta(){ $m=get_option('cgf_income'); return is_array($m)?$m:[]; }
function cgf_income_docs(){ $m=cgf_income_meta(); $b=!empty($m['file'])?cgf_get($m['file']):false; $d=$b?json_decode($b,true):null; return is_array($d)?$d:[]; }
/* מוסיף ומעדכן לפי מזהה המסמך. מה שכבר נשמר לא נמחק */
function cgf_income_merge($new,$open,$from,$to,$via){
	$d=cgf_income_docs(); foreach($new as $x) $d[$x['id']]=$x; $old=cgf_income_meta(); $f=cgf_put(wp_json_encode($d,JSON_UNESCAPED_UNICODE)); if(!$f) return false;
	update_option('cgf_income',['file'=>$f,'at'=>gmdate('c'),'from'=>$from,'to'=>$to,'via'=>$via,'n'=>count($d),'open'=>array_values($open),'err'=>''],false);
	if(!empty($old['file'])) cgf_unlink([['id'=>$old['file']]]); return true; }
function cgf_income_doc($x,$biz){ $r=(float)($x['currencyRate']??1)?:1; $c=(array)($x['client']??[]); $tax=(string)($c['taxId']??''); $ex=$x['amountExcludeVat']??(($x['amountDueVat']??0)+($x['amountExemptVat']??0));
	return ['id'=>(string)$x['id'],'kind'=>'doc','biz'=>$biz,'type'=>(int)$x['type'],'number'=>(string)($x['number']??''),'date'=>substr((string)$x['documentDate'],0,10),'status'=>(int)$x['status'],'client_id'=>(string)($c['id']??''),'client'=>mb_substr((string)($c['name']??''),0,160),'client_tax'=>$tax,
		'ex_vat'=>round((float)$ex*$r,2),'vat'=>round((float)($x['vat']??0)*$r,2),'opened'=>round((float)($x['amountOpened']??0)*$r,2),'internal'=>!empty($c['self'])||in_array($tax,CGF_OWN_TAX,true),
		'what'=>mb_substr(implode(' + ',array_unique(array_filter(array_map('trim',array_merge([(string)($x['description']??'')],array_map(fn($i)=>(string)($i['description']??''),(array)($x['income']??[]))))))),0,160),
		'tel'=>substr(preg_replace('/\D/','',(string)(($c['phone']??'')?:($c['mobile']??''))),-8),'mail'=>mb_strtolower(trim((string)(((array)($c['emails']??[]))[0]??''))),
		'pay'=>array_map(fn($y)=>[substr((string)($y['date']??''),0,10),(int)($y['type']??11),round((float)($y['price']??0)*((float)($y['currencyRate']??1)?:1),2)],array_values((array)($x['payment']??[])))]; }
function cgf_morning($p,$b,$t=''){ $r=wp_remote_post('https://api.greeninvoice.co.il/api/v1'.$p,['timeout'=>25,'headers'=>['Content-Type'=>'application/json']+($t?['Authorization'=>'Bearer '.$t]:[]),'body'=>wp_json_encode($b)]);
	if(is_wp_error($r)) throw new Exception('חשבונית ירוקה לא ענתה. כדאי לנסות שוב בעוד רגע'); $c=wp_remote_retrieve_response_code($r); $j=json_decode(wp_remote_retrieve_body($r),true);
	if($c===401||$c===403||($p==='/account/token'&&$c>=400&&$c<500)) throw new Exception('חשבונית ירוקה לא קיבלה את המפתח. צריך לבדוק שהמזהה והסוד הועתקו במלואם'); if($c>=300||!is_array($j)) throw new Exception('חשבונית ירוקה החזירה שגיאה ('.$c.')'); return $j; }
function cgf_morning_key(){ $k=json_decode((string)cgf_unseal(get_option('cgf_morning')),true); return is_array($k)&&!empty($k['id'])&&!empty($k['secret'])?$k:null; }
function cgf_income_fetch($k){
	$t=(string)(cgf_morning('/account/token',['id'=>$k['id'],'secret'=>$k['secret']])['token']??''); if($t==='') throw new Exception('חשבונית ירוקה לא קיבלה את המפתח');
	$m=cgf_income_meta(); $from=gmdate('Y-m-01',strtotime(gmdate('Y-m-01').' -3 months')); if(!empty($m['to'])&&$m['to']<$from) $from=substr($m['to'],0,8).'01'; $to=wp_date('Y-m-d',null,new DateTimeZone('Asia/Jerusalem'));
	$get=function($q) use($t){ $o=[]; for($p=1;$p<=40;$p++){ $j=cgf_morning('/documents/search',$q+['page'=>$p,'pageSize'=>100],$t); foreach((array)($j['items']??[]) as $x) if(!empty($x['id'])) $o[$x['id']]=cgf_income_doc($x,'hm'); if($p>=(int)($j['pages']??1)) break; } return $o; };
	$docs=$get(['fromDate'=>$from,'toDate'=>$to,'type'=>[300,305,320,330,400]]); $open=$get(['status'=>[0],'type'=>[300,305]]);
	if(!cgf_income_merge($open+$docs,array_keys($open),$from,$to,'morning')) throw new Exception('השמירה נכשלה'); return count($docs);
}
function cgf_income_sync(){ if(get_transient('cgf_inc_lock')) throw new Exception('עדכון כבר רץ עכשיו'); $k=cgf_morning_key(); if(!$k) throw new Exception('עוד לא חיברת את חשבונית ירוקה'); set_transient('cgf_inc_lock',1,90);
	try{ return cgf_income_fetch($k); }catch(\Throwable $e){ $m=cgf_income_meta(); $m['err']=$e->getMessage(); update_option('cgf_income',$m,false); throw $e; }finally{ delete_transient('cgf_inc_lock'); } }
add_action('cgf_hourly',function(){ $m=cgf_income_meta(); if(cgf_morning_key()&&strtotime($m['at']??'2000-01-01')<time()-6*HOUR_IN_SECONDS) try{ cgf_income_sync(); }catch(\Throwable $e){} });
function cgf_income_api($p,$post,$in){
	$out=function(){ $m=cgf_income_meta(); return ['at'=>$m['at']??null,'from'=>$m['from']??'','to'=>$m['to']??'','err'=>$m['err']??'','key'=>(bool)cgf_morning_key()]; };
	if($p==='income'&&!$post){ $m=$out(); if(($in['since']??'')!==''&&$in['since']===$m['at']) cgf_api_out($m+['same'=>true]); cgf_api_out($m+['open'=>cgf_income_meta()['open']??[],'docs'=>array_values(cgf_income_docs()),'extra'=>json_decode((string)cgf_unseal(get_option('cgf_income_extra')),true)]); }
	if($p==='income-sync'&&$post){ try{ $n=cgf_income_sync(); }catch(\Throwable $e){ cgf_api_out(['error'=>$e->getMessage()],400); } cgf_api_out($out()+['count'=>$n]); }
	if($p==='income-key'&&$post){ $id=trim((string)($in['id']??'')); $s=trim((string)($in['secret']??'')); if($id===''||$s===''||strlen($id)>200||strlen($s)>400) cgf_api_out(['error'=>'צריך להדביק גם את המזהה וגם את הסוד'],400);
		try{ $n=cgf_income_fetch(['id'=>$id,'secret'=>$s]); }catch(\Throwable $e){ cgf_api_out(['error'=>$e->getMessage()],400); } update_option('cgf_morning',cgf_seal(wp_json_encode(['id'=>$id,'secret'=>$s])),false); cgf_api_out($out()+['count'=>$n]); }
}
