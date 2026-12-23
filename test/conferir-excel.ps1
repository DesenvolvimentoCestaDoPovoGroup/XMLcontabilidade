# Uso: conferir-excel.ps1 -D pasta -Nomes a,b  (cada nome = par .xlsx/.json criado por gerar.mjs, fora de AppData)
param([string]$D,[string[]]$Nomes)
 Add-Type -AssemblyName System.Web.Extensions
$js=New-Object System.Web.Script.Serialization.JavaScriptSerializer; $js.MaxJsonLength=[int]::MaxValue
$xl=New-Object -ComObject Excel.Application; $xl.DisplayAlerts=$false
function Cmp($o,$x,$y){ $script:t++; $ex=($null -eq $x -or "$x" -eq ''); $ey=($null -eq $y -or "$y" -eq ''); if($ex -or $ey){$ok=$ex -and $ey}elseif($x -is [string]){$ok="$x" -ceq "$y"}else{$ok=[math]::Abs([double]$x-[double]$y) -lt 1e-7}; if(-not $ok){$script:f++; if($script:f -le 8){"DIFERE $o excel=[$x] sistema=[$y]"}} }
try {
  foreach($n in $Nomes){ $script:f=0;$script:t=0; $e=$js.DeserializeObject([IO.File]::ReadAllText("$D\$n.json",[Text.Encoding]::UTF8)); $wb=$xl.Workbooks.Open("$D\$n.xlsx",0,$true); $xl.CalculateFull(); $s=$wb.Worksheets.Item('Itens_NFe');$r=$wb.Worksheets.Item('Resumo_NFe');$a=$wb.Worksheets.Item('Autorizacao_Fiscal')
    $q=$e['itens'].Count; $v=$s.Range("AL3:AQ$($q+2)").Value2
    for($i=1;$i -le $q;$i++){ $c=1; foreach($k in 'credito','base','mvaAjustada','baseFinal','valor','memoria'){ Cmp "item $i $k" $v[$i,$c] $e['itens'][$i-1][$k]; $c++ } }
    $m=$e['notas'].Count; $v=$r.Range("A3:K$($m+2)").Value2
    for($i=1;$i -le $m;$i++){ $o=$e['notas'][$i-1]; Cmp "nota $i itens" $v[$i,6] $o['itens']; Cmp "nota $i base" $v[$i,7] $o['base']; Cmp "nota $i total" $v[$i,11] $o['total'] }
    Cmp 'tot itens' $s.Range("AP$([math]::Max(502,$q+2)+1)").Value2 $e['total']; Cmp 'tot resumo' $r.Range("K$([math]::Max(202,$m+2)+1)").Value2 $e['total']; Cmp 'tot aut' $a.Range('C13').Value2 $e['total']
    "${n}: itens=$q notas=$m comparacoes=$($script:t) falhas=$($script:f) total=$($a.Range('C13').Value2) filtro=$($s.AutoFilter.Range.Address())"; $wb.Close($false) }
} catch { "ERRO $_ linha $($_.InvocationInfo.ScriptLineNumber)" } finally { $xl.Quit() }
