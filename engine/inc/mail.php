<?php
if (!defined('ABSPATH')) exit;
function cgf_show($v){ return is_array($v)?implode(', ',$v):(string)$v; }
function cgf_fdate($f,$v){ return $f[2]==='date'&&preg_match('/^(\d{4})-(\d\d)-(\d\d)$/',$v,$m)?"$m[3].$m[2].$m[1]":$v; }
function cgf_local($utc,$fmt='d.m.Y H:i'){ return get_date_from_gmt($utc,$fmt); }
function cgf_mail_html($e,$skipped=[],$note='',$sep=[]){
	$F=cgf_forms()[$e->form]; $c="font-family:Arial,sans-serif;direction:rtl;text-align:right;"; $by=[];
	foreach($e->files as $x) $by[$x['field']][]=$x;
	$h='<!DOCTYPE html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head><body style="margin:0;padding:0;background:#f0f1f6">'.$note.'<table role="presentation" dir="rtl" width="100%" cellpadding="0" cellspacing="0" style="background:#f0f1f6"><tr><td align="center" style="padding:20px 8px"><table role="presentation" dir="rtl" width="640" cellpadding="0" cellspacing="0" style="width:100%;max-width:640px;background:#ffffff;border-radius:14px;overflow:hidden">';
	$h.='<tr><td style="'.$c.'background:#0b0d1a;padding:24px 22px;color:#ffffff"><div style="font-size:15px;color:#3ec873;font-weight:bold">CyberGuard</div><div style="font-size:23px;font-weight:bold;line-height:1.3;padding-top:6px;color:#ffffff">'.esc_html($e->name).'</div><div style="font-size:16px;padding-top:4px;color:#c9ccdc">'.esc_html($F['title']).'</div><div style="font-size:14px;padding-top:4px;color:#c9ccdc">שאלון מספר '.(int)$e->id.', התקבל ב-'.esc_html(cgf_local($e->created)).'</div></td></tr>';
	foreach($F['steps'] as $s){ $rows='';
		foreach($s[2] as $f){
			if($f[2]==='file'){ $l=[]; foreach($by[$f[0]]??[] as $x) $l[]=esc_html($x['name']).' ('.size_format($x['size']).')'.(in_array($x['id'],$skipped,true)?' - גדול מדי למייל, אפשר להוריד במערכת':(in_array($x['id'],$sep,true)?' - נשלח במייל נפרד, וזמין גם במערכת':' - מצורף')); $v=$l?implode('<br>',$l):''; }
			else $v=nl2br(esc_html(cgf_fdate($f,cgf_show($e->data[$f[0]]??''))));
			if($v==='') $v='<span style="color:#70758c">לא מולא</span>'; elseif(!empty($f[4]['ltr'])) $v='<span dir="ltr">'.$v.'</span>';
			$rows.='<tr><td valign="top" width="42%" style="'.$c.'padding:11px 14px;border-bottom:1px solid #e4e6ee;font-size:14px;line-height:1.45;color:#50556c">'.esc_html($f[1]).'</td><td valign="top" style="'.$c.'padding:11px 14px;border-bottom:1px solid #e4e6ee;font-size:16px;line-height:1.5;color:#131524;word-break:break-word">'.$v.'</td></tr>'; }
		$h.='<tr><td style="padding:22px 14px 0"><div style="'.$c.'font-size:18px;font-weight:bold;color:#131524;padding:0 14px 8px">'.esc_html($s[0]).'</div><table role="presentation" dir="rtl" width="100%" cellpadding="0" cellspacing="0" style="border-top:2px solid #7c4dff">'.$rows.'</table></td></tr>'; }
	$h.='<tr><td style="'.$c.'padding:24px 28px 28px"><a href="'.esc_url(cgf_home('?form='.(int)$e->id)).'" style="display:inline-block;background:#3ec873;color:#011c0a;font-weight:bold;font-size:16px;text-decoration:none;border-radius:10px;padding:13px 20px">פתיחה במערכת הטפסים</a><div style="font-size:13px;line-height:1.5;color:#50556c;padding-top:16px">המייל כולל פרטים אישיים וצילומי מסמכים. אין להעביר אותו למי שלא מטפל בתיק.</div></td></tr></table></td></tr></table></body></html>';
	return $h;
}
/* עותק קל של צילום למייל. המקור נשאר במערכת */
function cgf_light($b,$x){
	if(strlen($b)<900000||!in_array($x['ext'],['jpg','png','webp'],true)||!function_exists('imagecreatefromstring')) return [$b,$x['ext']];
	$s=@getimagesizefromstring($b); if(!$s||$s[0]*$s[1]>30000000) return [$b,$x['ext']];
	$i=@imagecreatefromstring($b); if(!$i) return [$b,$x['ext']];
	if($x['ext']==='jpg'&&function_exists('exif_read_data')){ $m=fopen('php://memory','r+'); fwrite($m,$b); rewind($m); $o=(int)((@exif_read_data($m)?:[])['Orientation']??1); fclose($m); $r=[3=>180,6=>-90,8=>90][$o]??0; if($r) $i=imagerotate($i,$r,0); }
	$sw=imagesx($i); $sh=imagesy($i); $k=min(1,2000/max($sw,$sh)); $w=(int)round($sw*$k); $h=(int)round($sh*$k);
	$c=imagecreatetruecolor($w,$h); imagefill($c,0,0,imagecolorallocate($c,255,255,255)); imagecopyresampled($c,$i,0,0,0,0,$w,$h,$sw,$sh); ob_start(); imagejpeg($c,null,82); $o=ob_get_clean();
	return $o&&strlen($o)<strlen($b)?[$o,'jpg']:[$b,$x['ext']];
}
/* שירות המיילים של האתר דוחה הודעות כבדות, לכן הקבצים מתחלקים לכמה מיילים */
function cgf_mail($e,$to=null){
	$to=$to?:array_values(array_filter(array_map('trim',explode(',',get_option('cgf_to'))),'is_email')); if(!$to) return false;
	$dir=trailingslashit(get_temp_dir()).'cgf'.bin2hex(random_bytes(8)); if(!mkdir($dir,0700)) return false;
	$bat=[[]]; $sum=0; $skip=[]; $n=[]; $all=[]; $big=[]; $sep=[];
	foreach($e->files as $x){ $b=cgf_get($x['id']); if($b===false){ $skip[]=$x['id']; continue; } [$b,$ext]=cgf_light($b,$x); $l=strlen($b); if($l>CGF_MAILONE){ $skip[]=$x['id']; continue; }
		$n[$x['field']]=($n[$x['field']]??0)+1; $p="$dir/".$x['field'].'_'.$n[$x['field']].'.'.$ext; file_put_contents($p,$b); $all[]=$p;
		if($l>CGF_MAILCAP){ $big[]=[$p]; $sep[]=$x['id']; continue; }
		if($sum&&$sum+$l>CGF_MAILCAP){ $bat[]=[]; $sum=0; } $sum+=$l; $bat[count($bat)-1][]=$p; if(count($bat)>1) $sep[]=$x['id']; }
	/* קובץ כבד יוצא תמיד לבד, כדי שהמייל עם התשובות יגיע בכל מקרה */
	$bat=array_merge($bat,$big);
	$hd=['Content-Type: text/html; charset=UTF-8']; if(is_email($e->email)) $hd[]='Reply-To: '.$e->email;
	$sub='שאלון חדש: '.$e->name.' - '.cgf_forms()[$e->form]['title']; $t=count($bat); $ok=true;
	foreach($bat as $i=>$att){ $txt=$i?'קבצים נוספים לשאלון מספר '.(int)$e->id.' של '.esc_html($e->name).'. מייל '.($i+1)." מתוך $t.":"הקבצים של השאלון הזה נשלחים ב-$t מיילים נפרדים. זה מייל 1 מתוך $t.";
		$note=$t>1?'<div style="font-family:Arial,sans-serif;direction:rtl;text-align:right;font-size:16px;line-height:1.5;padding:16px;color:#131524">'.$txt.'</div>':'';
		$ok=wp_mail($to,$sub.($i?' (קבצים '.($i+1)." מתוך $t)":''),$i?'<!DOCTYPE html><html lang="he" dir="rtl"><body>'.$note.'</body></html>':cgf_mail_html($e,$skip,$note,$sep),$hd,$att)&&$ok; }
	foreach($all as $p) @unlink($p); @rmdir($dir);
	global $wpdb; $wpdb->update(cgf_table(),['mailed'=>$ok?'yes':'failed'],['id'=>$e->id]); return $ok;
}
