// Exporta no próprio modelo da contabilidade (modelo.xlsx), com as fórmulas vivas.
import { unzipSync, zipSync, strFromU8, strToU8 } from './vendor/fflate.js';
import { formatarDoc } from './nfe.js';
import { DIFAL, PARCIAL, TOTAL, SEM, resumir } from './calc.js';

const frac = v => (v == null ? null : v / 100);
export const serialData = iso => (/^\d{4}-\d\d-\d\d$/.test(iso) ? Date.parse(iso + 'T00:00:00Z') / 864e5 + 25569 : null);

// [coluna, título, valor] na ordem da aba Itens_NFe
export const COLUNAS = [
  ['A', 'Chave NF-e', i => i.nota.chave], ['B', 'Nº NF', i => Number(i.nota.nNF)], ['C', 'Série', i => Number(i.nota.serie)],
  ['D', 'Data emissão', i => serialData(i.nota.emissao)], ['E', 'Emitente', i => i.nota.emitente],
  ['F', 'CNPJ emitente', i => formatarDoc(i.nota.docEmit)], ['G', 'UF origem', i => i.nota.ufOrigem],
  ['H', 'Destinatário', i => i.nota.destinatario], ['I', 'CNPJ destinatário', i => formatarDoc(i.nota.docDest)],
  ['J', 'UF destino', i => i.nota.ufDestino], ['K', 'Item', i => i.nItem], ['L', 'Código produto', i => i.codigo],
  ['M', 'Descrição produto', i => i.descricao], ['N', 'NCM', i => i.ncm], ['O', 'CEST', i => i.cest], ['P', 'CFOP', i => i.cfop],
  ['Q', 'CST/CSOSN', i => i.cst], ['R', 'Unidade', i => i.unidade], ['S', 'Quantidade', i => i.qtd], ['T', 'Valor unitário', i => i.vUnit],
  ['U', 'vProd', i => i.vProd], ['V', 'vDesc', i => i.vDesc], ['W', 'vFrete', i => i.vFrete], ['X', 'vSeg', i => i.vSeg],
  ['Y', 'vOutro', i => i.vOutro], ['Z', 'vIPI', i => i.vIPI], ['AA', 'vBC ICMS', i => i.vBC],
  ['AB', 'pICMS interestadual', i => frac(i.pICMS)], ['AC', 'vICMS origem', i => i.vICMS], ['AD', 'vBC ST', i => i.vBCST],
  ['AE', 'pICMS ST', i => frac(i.pICMSST)], ['AF', 'vICMS ST', i => i.vICMSST], ['AG', 'Tipo de cálculo', i => i.tipo],
  ['AH', 'Alíquota interna destino', i => frac(i.interna)], ['AI', 'FCP destino', i => frac(i.fcp)],
  ['AJ', 'Redução de base', i => frac(i.reducao)], ['AK', 'MVA original', i => frac(i.mva)],
  ['AL', 'Crédito ICMS admitido', i => i.calc.credito], ['AM', 'Base da operação', i => i.calc.base],
  ['AN', 'MVA ajustada', i => i.calc.mvaAjustada], ['AO', 'Base de cálculo final', i => i.calc.baseFinal],
  ['AP', 'VALOR A RECOLHER', i => i.calc.valor], ['AQ', 'Memória / alerta', i => i.calc.memoria],
];

const esc = s => String(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const vazio = v => v == null || v === '' || Number.isNaN(v);

function celula(ref, estilo, valor, formula) {
  const s = estilo ? ` s="${estilo}"` : '';
  if (formula) {
    // Valor já calculado, para aparecer também no Modo Protegido do Excel.
    return typeof valor === 'number' ? `<c r="${ref}"${s}><f>${formula}</f><v>${valor}</v></c>`
      : `<c r="${ref}"${s} t="str"><f>${formula}</f><v>${esc(valor ?? '')}</v></c>`;
  }
  if (vazio(valor)) return `<c r="${ref}"${s}/>`;
  return typeof valor === 'number' ? `<c r="${ref}"${s}><v>${valor}</v></c>`
    : `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(valor)}</t></is></c>`;
}

const linhaXml = (xml, n) => {
  const ini = xml.indexOf(`<row r="${n}"`);
  if (ini < 0) throw new Error(`modelo.xlsx sem a linha ${n}`);
  return xml.slice(ini, xml.indexOf('</row>', ini) + 6);
};
const lerCelulas = linha => [...linha.matchAll(/<c r="([A-Z]+)\d+"(?: s="(\d+)")?[^>]*>(?:<f>(.*?)<\/f>)?.*?<\/c>/g)]
  .map(([, col, estilo, formula]) => ({ col, estilo, formula }));
const mover = (formula, de, para) => formula.replace(new RegExp(`\\b([A-Z]{1,2})${de}\\b`, 'g'), `$1${para}`);

// A coluna AQ do modelo veio com um parêntese a menos, e o Excel recusa o arquivo inteiro por isso.
function fecharParenteses(formula) {
  const semTexto = formula.replace(/"[^"]*"/g, '');
  return formula + ')'.repeat(Math.max(0, semTexto.split('(').length - semTexto.split(')').length));
}

function trocar(xml, ref, valor) {
  const re = new RegExp(`<c r="${ref}"(?: s="(\\d+)")?[^>]*>(?:<f>(.*?)</f>)?.*?</c>`);
  if (!re.test(xml)) throw new Error(`modelo.xlsx sem a célula ${ref}`);
  return xml.replace(re, (_, estilo, formula) => celula(ref, estilo, valor, formula));
}

/** Troca as linhas de dados (3..ultima) e desloca totais/intervalos quando passa da capacidade do modelo. */
function montarAba(xml, ultimaModelo, nova, gerar, totais, extras) {
  const iniDados = xml.indexOf('<row r="3"');
  const iniTotal = xml.indexOf(`<row r="${ultimaModelo + 1}"`);
  if (iniDados < 0 || iniTotal < 0) throw new Error('modelo.xlsx com layout inesperado');
  let fim = xml.slice(iniTotal);
  const linhaTotal = linhaXml(fim, ultimaModelo + 1);
  fim = fim.replace(linhaTotal, () => linhaTotal.replace(/<c r="([A-Z]+)\d+" s="(\d+)"[^>]*><f>(.*?)<\/f>.*?<\/c>/g,
    (_, col, s, f) => celula(col + (ultimaModelo + 1), s, totais[col], f)));
  for (const d of [...extras, 1, 0]) // do maior para o menor, para não trocar duas vezes
    fim = fim.replace(new RegExp(`(r="|[A-Z])${ultimaModelo + d}(?=\\D)`, 'g'), `$1${nova + d}`);
  const linhas = [];
  for (let n = 3; n <= nova; n++) linhas.push(`<row r="${n}">${gerar(n)}</row>`);
  const cab = xml.slice(0, iniDados).replace(/(<dimension ref="A1:[A-Z]+)\d+"/, `$1${nova + Math.max(1, ...extras)}"`);
  return cab + linhas.join('') + fim;
}

// ---------- relatório do RMS ----------
const numeroOuTexto = v => (/^\d{1,15}$/.test(v ?? '') ? Number(v) : v);
const reais = c => (c == null ? null : c / 100);
// [título, largura, estilo do modelo, valor]
const TX = '9', DT = '10', RS = '13', CAB = '7';
const COL_RMS = [
  ['Estado', 26, TX, r => r.estado], ['Nota', 12, TX, r => numeroOuTexto(r.linha ? r.linha.nota : r.nota.nNF)], ['Série', 8, TX, r => numeroOuTexto(r.linha ? r.linha.serie : r.nota.serie)],
  ['Data da agenda', 14, DT, r => serialData(r.linha?.data)], ['Origem', 11, TX, r => r.linha?.origem], ['Destino', 11, TX, r => r.linha?.destino],
  ['Razão social (relatório)', 34, TX, r => r.linha?.razao], ['Valor (relatório)', 17, RS, r => reais(r.linha?.valor)], ['Situação no relatório', 18, TX, r => r.linha?.situacao],
  ['Razão social (XML)', 38, TX, r => r.nota?.emitente], ['CNPJ emitente (XML)', 20, TX, r => (r.nota ? formatarDoc(r.nota.docEmit) : '')], ['Valor (XML)', 17, RS, r => reais(r.valorXml)],
  ['Diferença', 15, RS, r => reais(r.diferenca)], ['Chave de acesso (XML)', 48, '8', r => r.nota?.chave], ['Observação', 60, TX, r => r.motivo],
];
const COL_SEM = COL_RMS.slice(0, 8);
const letra = i => String.fromCharCode(65 + i);

function abaRms(colunas, linhas, fora = []) {
  const linha = (n, celulas) => `<row r="${n}">${celulas.join('')}</row>`;
  const dados = (r, n) => linha(n, colunas.map(([, , s, f], i) => celula(letra(i) + n, s, f(r))));
  const xml = [linha(1, colunas.map(([t], i) => celula(letra(i) + 1, CAB, t))), ...linhas.map((r, i) => dados(r, i + 2))];
  if (fora.length) {
    const n = linhas.length + 3;
    xml.push(linha(n, [celula('A' + n, '2', 'XMLs fora do relatório: arquivos carregados que não correspondem a nenhuma linha acima')]), ...fora.map((r, i) => dados(r, n + 1 + i)));
  }
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${
    colunas.map(([, w], i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${xml.join('')}</sheetData><autoFilter ref="A1:${letra(colunas.length - 1)}${linhas.length + 1}"/></worksheet>`;
}
function acrescentarAbas(zip, abas) {
  const muda = (nome, f) => { zip[nome] = strToU8(f(strFromU8(zip[nome]))); };
  const folha = 'spreadsheetml.worksheet+xml';
  abas.forEach(([nome, xml], i) => {
    const n = 7 + i;
    zip[`xl/worksheets/sheet${n}.xml`] = strToU8(xml);
    muda('xl/workbook.xml', x => x.replace('</sheets>', `<sheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" name="${nome}" sheetId="${n}" r:id="rIdRms${n}"/></sheets>`));
    muda('xl/_rels/workbook.xml.rels', x => x.replace('</Relationships>', `<Relationship Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="/xl/worksheets/sheet${n}.xml" Id="rIdRms${n}"/></Relationships>`));
    muda('[Content_Types].xml', x => x.replace('</Types>', `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.${folha}"/></Types>`));
  });
}

/** Lista de cobrança: todas as linhas SEM XML, em CSV que o Excel brasileiro abre direto. */
export function gerarCsvSemXml(linhas) {
  const linha = v => v.join(';');
  // ="10-1" impede o Excel de trocar um código por data ou de tirar zeros à esquerda
  const cod = v => (/^\d+-\d+$|^0\d+$/.test(v) ? `="${v}"` : campoCsv(v));
  return '\ufeff' + [linha(['Estado', 'Nota', 'Série', 'Data da agenda', 'Origem', 'Destino', 'Razão social', 'Valor']),
    ...linhas.map(({ estado, linha: l }) => linha([estado, cod(l.nota), cod(l.serie), l.data.split('-').reverse().join('/'), cod(l.origem), cod(l.destino), campoCsv(l.razao), (l.valor / 100).toFixed(2).replace('.', ',')]))].join('\r\n');
}

export function gerarXlsx(modelo, notas, par, aut, conferencia = null) {
  const zip = unzipSync(modelo);
  const aba = n => `xl/worksheets/sheet${n}.xml`;
  const ler = n => strFromU8(zip[aba(n)]);
  const gravar = (n, xml) => { zip[aba(n)] = strToU8(xml); };
  const itens = notas.flatMap(n => n.itens);
  const ultItem = Math.max(502, itens.length + 2), ultNota = Math.max(202, notas.length + 2);
  const geral = resumir(itens);

  // Itens_NFe
  const x3 = ler(3);
  const molde = lerCelulas(linhaXml(x3, 6));
  const valores = Object.fromEntries(COLUNAS.map(([c, , f]) => [c, f]));
  gravar(3, montarAba(x3, 502, ultItem, n => {
    const it = itens[n - 3];
    return molde.map(({ col, estilo, formula }) => {
      let f = formula && mover(formula, 6, n);
      if (f) f = fecharParenteses(f);
      // Sem alíquota interna, 1-"" dava #VALOR! na base do DIFAL em vez de ficar em branco.
      if (col === 'AO') f = f.replaceAll(`1-IF(AH${n}="","",`, `1-IF(AH${n}="",0,`);
      if (it && col === 'AL' && it.credito != null) f = null; // crédito digitado substitui a fórmula
      // No modelo, 140% (1,4) seria dividido por 100 de novo; nessas linhas usa o valor direto.
      if (it?.mva > 100 && col === 'AN') f = f.replaceAll(`IF(AK${n}&gt;1,AK${n}/100,AK${n})`, `AK${n}`);
      return celula(col + n, estilo, it ? valores[col](it) : null, f);
    }).join('');
  }, { AP: geral.total }, []));

  // Resumo_NFe
  const x4 = ler(4);
  const molde4 = lerCelulas(linhaXml(x4, 6));
  const linhas4 = notas.map(n => {
    const r = resumir(n.itens);
    return { A: n.chave, B: Number(n.nNF), C: n.emitente, D: n.ufOrigem, E: n.ufDestino, F: r.itens, G: r.base,
      H: r.valor[DIFAL], I: r.valor[PARCIAL], J: r.valor[TOTAL], K: r.total };
  });
  gravar(4, montarAba(x4, 202, ultNota, n => molde4.map(({ col, estilo, formula }) => {
    // Curinga força comparação como texto: sem ele o Excel compara só 15 dígitos da chave e mistura notas.
    const f = formula && mover(formula, 6, n).replace(/(COUNTIF|SUMIFS?)\((.*)$/, (_, fn, resto) =>
      `${fn}(${resto.replace(new RegExp(`,A${n}(?=[,)])`), `,A${n}&amp;"*"`)}`);
    return celula(col + n, estilo, linhas4[n - 3]?.[col], f);
  }).join(''), { G: geral.base, H: geral.valor[DIFAL], I: geral.valor[PARCIAL], J: geral.valor[TOTAL], K: geral.total }, [3]));

  // Parametros
  let x2 = ler(2);
  for (const [ref, v] of [['B3', par.metodo], ['B4', par.fcpNoDenominador], ['B5', par.uf], ['B6', frac(par.interna)],
    ['B7', frac(par.fcp)], ['B8', par.responsavel], ['B9', par.aprovador]]) x2 = trocar(x2, ref, v);
  gravar(2, x2);

  // Autorizacao_Fiscal
  let x5 = ler(5).replace(/\$502\b/g, `$$${ultItem}`).replace(/<f>(Parametros!B[589])<\/f>/g, '<f>$1&amp;""</f>');
  const aprov = [['B3', aut.empresa], ['B4', aut.cnpj], ['D3', aut.periodo], ['D4', par.uf], ['B5', par.responsavel],
    ['D5', serialData(aut.data)], ['B6', par.aprovador], ['D6', par.metodo], ['A16', aut.obs],
    ['B13', geral.qtd[DIFAL] + geral.qtd[PARCIAL] + geral.qtd[TOTAL]], ['C13', geral.total]];
  [DIFAL, PARCIAL, TOTAL, SEM].forEach((t, i) => aprov.push([`B${9 + i}`, geral.qtd[t]], [`C${9 + i}`, geral.valor[t]]));
  for (const [ref, v] of aprov) x5 = trocar(x5, ref, v);
  gravar(5, x5);

  // Leia-me falava das linhas de exemplo, que não existem no arquivo gerado
  gravar(1, trocar(trocar(ler(1), 'A12', 'Origem'), 'B12', 'Itens importados dos XML pelo sistema de conferência. As fórmulas continuam ativas.'));
  const wb = 'xl/workbook.xml';
  zip[wb] = strToU8(strFromU8(zip[wb]).replace(/\$AQ\$502/, `$$AQ$$${ultItem}`).replace(/\$K\$202/, `$$K$$${ultNota}`));
  // O modelo traz a data de criação em formato inválido ("+00:00Z"), outro motivo de o Excel recusá-lo.
  const agora = new Date().toISOString().slice(0, 19) + 'Z', core = 'docProps/core.xml';
  zip[core] = strToU8(strFromU8(zip[core]).replace(/>[^<]*(<\/dcterms:(?:created|modified)>)/g, `>${agora}$1`));
  if (conferencia) acrescentarAbas(zip, [['Conferencia_RMS', abaRms(COL_RMS, conferencia.linhas, conferencia.fora)], ['Sem_XML', abaRms(COL_SEM, conferencia.linhas.filter(r => r.estado === 'SEM XML'))]]);
  return zipSync(zip, { level: 6 });
}

const campoCsv = v => {
  if (vazio(v)) return '';
  if (typeof v === 'number') return String(Number(v.toFixed(10))).replace('.', ',');
  if (/^\d+$/.test(v) && (v.length > 15 || v[0] === '0')) v = `="${v}"`; // preserva zeros à esquerda e a chave
  else if (/^[=+\-@\t]/.test(v)) v = `'${v}`; // texto do XML não pode virar fórmula
  return /[;"\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
};
export function gerarCsv(itens) {
  const linhas = [COLUNAS.map(c => c[1]).join(';')];
  for (const it of itens) linhas.push(COLUNAS.map(([col, , f]) =>
    (col === 'D' ? it.nota.emissao.split('-').reverse().join('/') : campoCsv(f(it)))).join(';'));
  return '\ufeff' + linhas.join('\r\n');
}
