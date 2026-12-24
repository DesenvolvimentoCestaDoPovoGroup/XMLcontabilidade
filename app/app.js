import { unzipSync } from './vendor/fflate.js';
import { lerNota, decodificar, formatarDoc } from './nfe.js?v=3';
import { calcular, resumir, TIPOS, DIFAL, PARCIAL, TOTAL, SEM } from './calc.js';
import { passos, situacao, usa, falta } from './passos.js';
import { gerarXlsx, gerarCsv, gerarCsvSemXml } from './planilha.js?v=3';
import { lerRelatorio } from './relatorio.js';
import { cruzar, COM, FALTA, CONFERIR, FORA } from './cruzamento.js';
import { gerarPdf } from './folha-pdf.js';

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const h = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const casas = (v, min, max = min) => (v == null ? '' : v.toLocaleString('pt-BR', { minimumFractionDigits: min, maximumFractionDigits: max }));
const din = v => casas(v, 2), porc = v => (v == null ? '' : casas(v, 0, 4) + '%');
const dataBr = iso => iso.split('-').reverse().join('/');
const PASSO = 300, CHAVE_PAR = 'conferencia-nfe-parametros', LIMITE_RMS = 500;

let relatorio = null, conferencia = null, ufAuto = false;
let notas = [], visiveis = [], limite = PASSO, filtro = 'todos', sujo = false, aberto = null;
const sel = new Set();
const par = { metodo: 'Base dupla', fcpNoDenominador: 'Sim', uf: '', interna: null, fcp: null, responsavel: '', aprovador: '' };
try { Object.assign(par, JSON.parse(localStorage.getItem(CHAVE_PAR) ?? '{}')); } catch { /* armazenamento bloqueado */ }
const hoje = new Date();
const autVazia = () => ({ empresa: '', cnpj: '', periodo: '', obs: '',
  data: `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}` });
const aut = autVazia();

const itens = () => notas.flatMap(n => n.itens);
const recalcular = lista => lista.forEach(it => { it.calc = calcular(it, par); });

// ---------- números digitados ----------
const LIMITES = { interna: [0, 99.99], fcp: [0, 99.99], reducao: [0, 100], mva: [0, 10000], pICMS: [0, 100], credito: [0, 1e12] };
function lerNumero(txt, campo) {
  let t = txt.replace(/[%\sR$]/g, '');
  if (!t) return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (campo === 'credito' && /^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  const n = /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN, [min, max] = LIMITES[campo];
  return n >= min && n <= max ? n : NaN;
}
function validar(el, campo) {
  const v = lerNumero(el.value, campo), ruim = Number.isNaN(v);
  el.setAttribute('aria-invalid', ruim);
  el.title = ruim ? `Informe um número entre ${LIMITES[campo][0]} e ${casas(LIMITES[campo][1], 0, 2)}` : '';
  return v;
}
const mostrar = v => (v == null ? '' : casas(v, 0, 4).replace(/\./g, ''));

// ---------- importação ----------
/** Separa o que foi solto na página: relatório do RMS de um lado, XMLs do outro. */
async function receber(arquivos) {
  const rel = arquivos.filter(a => /\.(pdf|xlsx?|csv)$/i.test(a.name)), xmls = arquivos.filter(a => !rel.includes(a));
  if (xmls.length) await importar(xmls);
  if (rel.length > 1) { irPara('rms'); erroRms(`Solte um relatório por vez. Recebi ${rel.length}: ${rel.map(a => a.name).join(', ')}`); }
  else if (rel.length) await importarRelatorio(rel[0]);
}
async function importar(arquivos) {
  const problemas = [], entradas = [];
  if (!arquivos.length) return;
  $('#avisos').hidden = false; $('#avisos').textContent = `Lendo ${arquivos.length} ${arquivos.length === 1 ? 'arquivo' : 'arquivos'}…`;
  for (const arq of arquivos) {
    try {
      const bytes = new Uint8Array(await arq.arrayBuffer());
      if (/\.zip$/i.test(arq.name)) {
        const dentro = Object.entries(unzipSync(bytes, { filter: f => /\.xml$/i.test(f.name) }));
        if (!dentro.length) problemas.push(`${arq.name}: nenhum XML dentro do zip`);
        for (const [nome, b] of dentro) entradas.push([nome, b]);
      } else entradas.push([arq.name, bytes]);
    } catch { problemas.push(`${arq.name}: não foi possível abrir`); }
  }
  let novas = 0;
  for (const [nome, bytes] of entradas) {
    try {
      const nota = lerNota(decodificar(bytes), nome);
      if (notas.some(n => n.chave === nota.chave)) { problemas.push(`${nome}: a nota ${nota.nNF} já estava na lista`); continue; }
      recalcular(nota.itens); notas.push(nota); novas++;
    } catch (e) { problemas.push(`${nome}: ${e.message}`); }
  }
  if (novas) {
    sujo = true;
    if (!par.uf) { par.uf = notas[0].ufDestino; ufAuto = true; }
    const d = new Set(notas.map(n => n.docDest));
    if (d.size === 1) { aut.empresa ||= notas[0].destinatario; aut.cnpj ||= formatarDoc(notas[0].docDest); }
    if (!aut.periodo) {
      const m = [...new Set(notas.map(n => n.emissao.slice(0, 7)))].sort().map(x => x.split('-').reverse().join('/'));
      aut.periodo = m.length > 1 ? `${m[0]} a ${m.at(-1)}` : m[0];
    }
  }
  avisar(problemas);
  if (novas) recado(`${novas} ${novas === 1 ? 'nota adicionada' : 'notas adicionadas'}`);
  tudo();
}
const erroRms = m => { $('#erroRms').textContent = m; $('#erroRms').hidden = !m; };
let leitura = 0;
async function importarRelatorio(arquivo) {
  const vez = ++leitura, status = t => { if (vez === leitura) $('#statusRms').textContent = `Lendo ${arquivo.name}${t ? `: ${t}` : ''}…`; };
  irPara('rms'); erroRms(''); status('');
  try {
    const novo = await lerRelatorio(arquivo, status);
    if (vez !== leitura) return; // outro arquivo foi escolhido no meio da leitura
    relatorio = novo; $('#filtroRms').value = 'trabalho'; $('#buscaRms').value = '';
  } catch (e) {
    if (vez !== leitura) return;
    erroRms(`${arquivo.name}: ${e.message}.${relatorio ? ` O relatório anterior (${relatorio.arquivo}) continua valendo.` : ''}`);
  }
  tudo();
}
function avisar(lista) {
  const a = $('#avisos');
  a.hidden = !lista.length;
  a.innerHTML = lista.length ? `<ul>${lista.map(p => `<li>${h(p)}</li>`).join('')}</ul><button>Fechar</button>` : '';
}

let sumir;
function recado(texto, desfazer) {
  const r = $('#recado');
  clearTimeout(sumir);
  r.innerHTML = `<span>${h(texto)}</span>${desfazer ? '<button>Desfazer</button>' : ''}`;
  r.hidden = false;
  if (desfazer) r.querySelector('button').onclick = () => { r.hidden = true; desfazer(); sujo = true; tudo(); };
  sumir = setTimeout(() => { r.hidden = true; }, desfazer ? 12000 : 4000);
}

// ---------- tabela de itens ----------
const achados = it => [...it.achados, ...it.nota.achados.map(a => ({ ...a, m: `Nota: ${a.m}` }))];
const COL = [ // id, título, conteúdo, classe, essencial
  ['chave', 'Chave NF-e', i => h(i.nota.chave)], ['serie', 'Série', i => h(i.nota.serie)], ['emissao', 'Emissão', i => dataBr(i.nota.emissao)],
  ['emit', 'Emitente', i => h(i.nota.emitente)], ['cnpjE', 'CNPJ emitente', i => h(formatarDoc(i.nota.docEmit))], ['ufo', 'UF origem', i => h(i.nota.ufOrigem)],
  ['dest', 'Destinatário', i => h(i.nota.destinatario)], ['cnpjD', 'CNPJ destinatário', i => h(formatarDoc(i.nota.docDest))], ['ufd', 'UF destino', i => h(i.nota.ufDestino)],
  ['codigo', 'Código', i => h(i.codigo)], ['ncm', 'NCM', i => h(i.ncm), '', 1], ['cest', 'CEST', i => h(i.cest)], ['cfop', 'CFOP / CST', i => `${h(i.cfop)} / ${h(i.cst)}`, '', 1], ['un', 'Un.', i => h(i.unidade)], ['qtd', 'Qtd', i => casas(i.qtd, 0, 4), 'n'], ['vUnit', 'Unitário', i => casas(i.vUnit, 2, 4), 'n'],
  ['vProd', 'vProd', i => din(i.vProd), 'n', 1], ['vDesc', 'vDesc', i => din(i.vDesc), 'n'], ['vFrete', 'vFrete', i => din(i.vFrete), 'n'], ['vSeg', 'vSeg', i => din(i.vSeg), 'n'],
  ['vOutro', 'vOutro', i => din(i.vOutro), 'n'], ['vIPI', 'vIPI', i => din(i.vIPI), 'n'], ['vBC', 'vBC ICMS', i => din(i.vBC), 'n'],
  ['pICMS', 'pICMS', i => (i.pICMSdoXml ? porc(i.pICMS) : campo(i, 'pICMS', 'pICMS interestadual')), i => (i.pICMSdoXml ? 'n' : 'p'), 1],
  ['vICMS', 'vICMS origem', i => din(i.vICMS), 'n'], ['vBCST', 'vBC ST', i => din(i.vBCST), 'n'], ['pST', 'pICMS ST', i => porc(i.pICMSST), 'n'], ['vST', 'vICMS ST', i => din(i.vICMSST), 'n'],
  ['tipo', 'Tipo de cálculo', i => `<select data-f="tipo" aria-label="Tipo de cálculo, item ${i.nItem}">${opcoes(i.tipo)}</select>`, 'p', 1],
  ['interna', 'Interna %', i => campo(i, 'interna', 'Alíquota interna'), 'p', 1], ['fcp', 'FCP %', i => campo(i, 'fcp', 'FCP'), 'p', 1],
  ['reducao', 'Redução %', i => campo(i, 'reducao', 'Redução de base'), 'p', 1], ['mva', 'MVA %', i => campo(i, 'mva', 'MVA original'), 'p', 1],
  ['credito', 'Crédito ICMS', i => campo(i, 'credito', 'Crédito de ICMS admitido'), 'p', 1],
  ['base', 'Base da operação', i => din(i.calc.base), 'c n'], ['mvaAj', 'MVA ajustada', i => (i.calc.mvaAjustada == null ? '' : casas(i.calc.mvaAjustada * 100, 2) + '%'), 'c n'],
  ['baseF', 'Base final', i => din(i.calc.baseFinal), 'c n'],
  ['sit', 'Situação', i => { const [t, c] = situacao(i), a = achados(i); return `<span class="${c}">${t}</span>${a.length ? `, <span class="${a.some(x => x.erro) ? 'erro' : 'aviso'}">${a.length} ${a.length === 1 ? 'divergência' : 'divergências'}</span>` : ''}`; }, 'c', 1],
  ['valor', 'A recolher', i => din(i.calc.valor), 'c n ult', 1],
];
const opcoes = v => ['', ...TIPOS].map(t => `<option value="${t}"${t === v ? ' selected' : ''}>${t ? t[0] + (t === DIFAL ? t.slice(1) : t.slice(1).toLowerCase()) : 'Definir'}</option>`).join('');
const campo = (i, f, rotulo) => `<input data-f="${f}" inputmode="decimal" aria-label="${rotulo}, item ${i.nItem}" value="${mostrar(i[f])}" placeholder="${dica(i, f)}"${usa(i.tipo, f) ? '' : ' disabled'}>`;
const dica = (i, f) => (falta(i, f) ? 'informe' : f === 'credito' ? din(i.vICMS) : '');
const FORM = ['pICMS', 'interna', 'fcp', 'reducao', 'mva', 'credito'];
const classe = (c, i) => {
  const k = typeof c[3] === 'function' ? c[3](i) : c[3] ?? '';
  return k !== 'p' || !FORM.includes(c[0]) ? k : falta(i, c[0]) ? 'p falta' : usa(i.tipo, c[0]) ? 'p' : 'p fora';
};
const chaveGrupo = i => ($('#agrupar').value === 'ncm' ? i.ncm : i.nota.chave);
// Com o painel aberto, os dados do XML já estão nele: a tabela fica só com o que se preenche.
const NO_PAINEL = ['ncm', 'cfop', 'vProd', 'sit'];
const colunas = () => COL.filter(c => $('#todas').checked || (c[4] && !(aberto && NO_PAINEL.includes(c[0]))));

const FILTROS = {
  todos: ['Todos', () => true], semTipo: ['Sem tipo', i => !i.tipo],
  falta: ['Falta dado', i => i.calc.memoria.startsWith('⚠')], diverge: ['Divergência', i => achados(i).length > 0],
};
function filtrar() {
  const q = $('#busca').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  visiveis = itens().filter(i => FILTROS[filtro][1](i) && q.every(p =>
    `${i.nota.nNF} ${i.nota.chave} ${i.nota.emitente} ${i.codigo} ${i.descricao} ${i.ncm} ${i.cfop} ${i.cst}`.toLowerCase().includes(p)));
  if ($('#agrupar').value === 'ncm') visiveis.sort((a, b) => a.ncm.localeCompare(b.ncm));
}
function linhaGrupo(i, largura) {
  const g = visiveis.filter(x => chaveGrupo(x) === chaveGrupo(i)), r = resumir(g), marcados = g.filter(x => sel.has(x)).length;
  const porNcm = $('#agrupar').value === 'ncm', n = i.nota, qtd = `${g.length} ${g.length === 1 ? 'item' : 'itens'}`;
  const meta = porNcm ? [qtd, `${new Set(g.map(x => x.nota)).size === 1 ? '1 nota' : new Set(g.map(x => x.nota)).size + ' notas'}`, `base ${din(r.base)}`]
    : [h(n.emitente), `${h(n.ufOrigem)} → ${h(n.ufDestino)}`, dataBr(n.emissao), qtd, `base ${din(r.base)}`];
  return `<tr class="grupo"><td class="f" colspan="3"><label><input type="checkbox" data-grupo="${h(chaveGrupo(i))}"${marcados === g.length ? ' checked' : ''}${marcados && marcados < g.length ? ' data-parcial' : ''}>
    ${porNcm ? `NCM ${h(i.ncm)}` : `NF ${h(n.nNF)}`}</label></td><td colspan="${largura - 1}">${meta.join(', ')}</td><td class="ult n" data-total="${h(chaveGrupo(i))}">${din(r.total)}</td></tr>`;
}
function desenharTabela() {
  const cs = colunas();
  $('#tabela thead').innerHTML = `<tr><th class="f f0"><input type="checkbox" id="selTudo" aria-label="Selecionar todos os itens do filtro"></th>
    <th class="f f1">Item</th><th class="f f2">Produto</th>${cs.map(c => `<th class="${typeof c[3] === 'string' ? c[3] : 'n'}${['interna', 'fcp', 'reducao', 'mva', 'credito'].includes(c[0]) ? ' n' : ''}">${c[1]}</th>`).join('')}</tr>`;
  let grupo;
  $('#tabela tbody').innerHTML = visiveis.slice(0, limite).map((i, k) => {
    const cab = chaveGrupo(i) === grupo ? '' : linhaGrupo(i, cs.length);
    grupo = chaveGrupo(i);
    return `${cab}<tr data-k="${k}" class="${sel.has(i) ? 'sel' : ''}${i === aberto ? ' aberto' : ''}"><td class="f f0"><input type="checkbox" data-sel aria-label="Selecionar item ${i.nItem} da nota ${h(i.nota.nNF)}"${sel.has(i) ? ' checked' : ''}></td>
      <td class="f f1">${i.nItem}</td><td class="f f2"><button data-abrir title="${h(i.descricao)}">${h(i.descricao)}</button></td>
      ${cs.map(c => `<td data-c="${c[0]}" class="${classe(c, i)}">${c[2](i)}</td>`).join('')}</tr>`;
  }).join('');
  for (const c of $$('[data-parcial]')) c.indeterminate = true;
  $('#semResultado').hidden = visiveis.length > 0;
  $('#mais').hidden = visiveis.length <= limite;
  $('#mais').textContent = `Mostrar mais (${visiveis.length - limite} restantes)`;
  painel(); detalhe();
}
function atualizarLinha(tr, it) {
  for (const c of colunas()) {
    const td = tr.querySelector(`[data-c=${c[0]}]`), el = td.querySelector('[data-f]');
    if (!el) { if (/\bc\b/.test(td.className)) td.innerHTML = c[2](it); continue; }
    td.className = classe(c, it);
    if (c[0] === 'tipo') { el.value = it.tipo; continue; }
    el.disabled = !usa(it.tipo, c[0]); el.placeholder = dica(it, c[0]);
    if (el.getAttribute('aria-invalid') !== 'true') el.value = mostrar(it[c[0]]);
  }
  const g = chaveGrupo(it), total = $$('[data-total]').find(x => x.dataset.total === g);
  if (total) total.textContent = din(resumir(visiveis.filter(x => chaveGrupo(x) === g)).total);
}
function painel() {
  const todos = itens(), r = resumir(todos), prontos = r.itens - r.semTipo - r.pendentes;
  $('#filtros').innerHTML = Object.entries(FILTROS).map(([k, [nome, f]]) =>
    `<button data-filtro="${k}" aria-pressed="${k === filtro}">${nome} <b>${todos.filter(f).length}</b></button>`).join('');
  $('#resumo').innerHTML = `<div><dt>Itens resolvidos</dt><dd>${prontos} de ${r.itens}<progress value="${prontos}" max="${r.itens || 1}" aria-label="Itens resolvidos"></progress></dd></div>
    ${[['Notas', notas.length], ['Base da operação', din(r.base)], ['DIFAL', din(r.valor[DIFAL])], ['Antecipação parcial', din(r.valor[PARCIAL])], ['Antecipação total', din(r.valor[TOTAL])]]
      .map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}<div class="total"><dt>Total a recolher</dt><dd>R$ ${din(r.total)}</dd></div>`;
  $('#lote').hidden = !sel.size;
  $('#qtdSel').textContent = `${sel.size} ${sel.size === 1 ? 'selecionado' : 'selecionados'}`;
  const t = $('#selTudo');
  if (t) {
    const n = visiveis.filter(i => sel.has(i)).length;
    t.checked = n > 0 && n === visiveis.length; t.indeterminate = n > 0 && n < visiveis.length;
  }
}
/** Painel lateral: a conta com os números do item, as divergências e os dados do XML. */
function detalhe() {
  const p = $('#painel'), i = aberto;
  p.hidden = !i;
  if (!i) { p.innerHTML = ''; return; }
  const k = visiveis.indexOf(i), a = achados(i), [sit, cor] = situacao(i), n = i.nota;
  const dados = [['Código', i.codigo], ['NCM', i.ncm], ['CEST', i.cest], ['CFOP', i.cfop], ['CST/CSOSN', i.cst], ['Quantidade', `${casas(i.qtd, 0, 4)} ${i.unidade}`], ['Valor unitário', casas(i.vUnit, 2, 4)],
    ['vProd', din(i.vProd)], ['vBC ICMS', din(i.vBC)], ['pICMS', porc(i.pICMS)], ['vICMS', din(i.vICMS)], ['vBC ST', din(i.vBCST)], ['vICMS ST', din(i.vICMSST)],
    ['Nota', `${n.nNF}, série ${n.serie}`], ['Emissão', dataBr(n.emissao)], ['Emitente', n.emitente], ['Destinatário', n.destinatario], ['Chave', n.chave]].filter(d => d[1]);
  p.innerHTML = `<header><span>NF ${h(n.nNF)}, item ${i.nItem}</span><button data-ir="-1" aria-label="Item anterior"${k <= 0 ? ' disabled' : ''}>↑</button>
    <button data-ir="1" aria-label="Próximo item"${k < 0 || k >= visiveis.length - 1 ? ' disabled' : ''}>↓</button><button data-fechar>Fechar</button></header>
    <h2>${h(i.descricao)}</h2><p class="${cor}">${sit}</p>
    <h3>Memória de cálculo</h3>${passos(i, par).map(([r, conta, v]) => `<div class="passo"><span>${r}</span><span>${v}</span><small>${conta}</small></div>`).join('')}
    <h3>Conferência do XML</h3>${a.length ? `<ul>${a.map(x => `<li class="${x.erro ? 'erro' : 'aviso'}">${h(x.m)}</li>`).join('')}</ul>` : '<p class="ok">Nenhuma divergência encontrada</p>'}
    <h3>Dados da nota</h3><dl class="dados">${dados.map(([r, v]) => `<dt>${r}</dt><dd>${h(v)}</dd>`).join('')}</dl>`;
}
function abrirItem(i) {
  const mudou = !aberto !== !i;
  aberto = i;
  if (mudou) desenharTabela();
  for (const tr of $$('#tabela tr[data-k]')) tr.classList.toggle('aberto', visiveis[tr.dataset.k] === i);
  $('#tabela tr.aberto')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  detalhe();
}

/** Ao definir o tipo, traz a alíquota/FCP padrão se o item ainda não tem e vai para a UF dos parâmetros. */
function definirTipo(it, tipo) {
  it.tipo = tipo;
  if (!tipo || tipo === SEM || (par.uf && par.uf !== it.nota.ufDestino)) return;
  it.interna ??= par.interna;
  if (tipo === DIFAL) it.fcp ??= par.fcp;
}

// ---------- relatório do RMS ----------
const reais = c => (c == null ? '' : din(c / 100));
const inteiro = n => n.toLocaleString('pt-BR');
const COR = { [COM]: 'ok', [FALTA]: '', [CONFERIR]: 'aviso', [FORA]: 'neutro' };
function desenharStatusRms() {
  const r = relatorio;
  $('#semRms').hidden = !!r; $('#conferencia').hidden = !r; $('#btRms').classList.toggle('principal', !r);
  if (!r) { $('#statusRms').textContent = ''; return; }
  const periodo = r.inicio ? `${dataBr(r.inicio)} a ${dataBr(r.fim)}` : 'sem data', dif = r.totalImpresso == null ? null : r.total - r.totalImpresso;
  const alertas = [
    dif && `A soma das linhas (R$ ${reais(r.total)}) não bate com o total impresso (R$ ${reais(r.totalImpresso)}). Diferença de R$ ${reais(dif)}.`,
    r.naoLidas && `${r.naoLidas} ${r.naoLidas === 1 ? 'linha parece nota, mas não foi lida' : 'linhas parecem notas, mas não foram lidas'}.`,
    (r.semSerie || r.semRazao) && `O arquivo não tem a coluna ${[r.semSerie && 'Série', r.semRazao && 'Razão Social'].filter(Boolean).join(' nem ')}: sem chave de acesso, nenhuma nota é casada sozinha.`,
  ].filter(Boolean);
  $('#statusRms').innerHTML = `${h(r.arquivo)}: ${inteiro(r.notas.length)} ${r.notas.length === 1 ? 'nota' : 'notas'}, ${periodo}, total R$ ${reais(r.total)}${dif === 0 ? ', igual ao total impresso' : ''}${alertas.map(a => `<p class="aviso">Atenção: ${h(a)}</p>`).join('')}`;
  $('#criterio').textContent = r.notas.some(n => n.chave)
    ? 'Linha com chave de acesso válida casa só pela chave. As outras casam por nota + série + valor + fornecedor.'
    : 'O cruzamento é nota + série + valor + fornecedor, porque o relatório não traz chave de acesso nem CNPJ. Valor divergente aparece como CONFERIR VALOR, nunca como casado.';
}
function desenharRms() {
  desenharStatusRms();
  if (!conferencia) return;
  const c = conferencia;
  $('#numRms').innerHTML = [['Notas no relatório', inteiro(c.total)], ['Com XML', inteiro(c.com)], ['Sem XML', inteiro(c.sem)], ['Conferir valor', inteiro(c.conferir)], ['XML fora do relatório', inteiro(c.fora.length)]]
    .map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('') + `<div class="total"><dt>Valor total sem XML</dt><dd>R$ ${reais(c.valorSem)}</dd></div>`;
  $('#csvSem').disabled = !c.sem;
  const de = e => c.linhas.filter(r => r.estado === e);
  const base = { trabalho: () => [...de(CONFERIR), ...de(FALTA)], todas: () => [...c.linhas, ...c.fora], com: () => de(COM), fora: () => c.fora }[$('#filtroRms').value]();
  const q = $('#buscaRms').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const lista = q.length ? base.filter(r => { const t = `${r.linha?.nota ?? r.nota.nNF} ${r.linha?.origem ?? ''} ${r.linha?.destino ?? ''} ${r.linha?.razao ?? ''} ${r.nota?.emitente ?? ''} ${r.nota?.chave ?? ''} ${reais(r.linha?.valor ?? r.valorXml)}`.toLowerCase(); return q.every(p => t.includes(p)); }) : base;
  const sit = relatorio.notas.some(n => n.situacao);
  $('#tabRms thead').innerHTML = `<tr>${['Estado', '#Nota', '#Série', 'Data da agenda', '#Origem', '#Destino', ...(sit ? ['Situação'] : []), 'Razão social (relatório)', '#Valor (relatório)', 'Razão social (XML)', '#Valor (XML)', '#Diferença', 'Chave de acesso (XML)']
    .map(t => (t[0] === '#' ? `<th class="n">${t.slice(1)}</th>` : `<th>${t}</th>`)).join('')}</tr>`;
  $('#tabRms tbody').innerHTML = lista.slice(0, LIMITE_RMS).map(r => {
    const l = r.linha ?? {}, n = r.nota;
    return `<tr><td><strong class="${COR[r.estado]}">${r.estado}</strong>${r.motivo ? `<small>${h(r.motivo)}</small>` : ''}</td><td class="n">${h(l.nota ?? n.nNF)}</td><td class="n">${h(l.serie ?? n.serie)}</td><td class="mono">${l.data ? dataBr(l.data) : ''}</td><td class="n">${h(l.origem)}</td><td class="n">${h(l.destino)}</td>${sit ? `<td>${h(l.situacao)}</td>` : ''}
      <td>${h(l.razao)}</td><td class="n">${reais(l.valor)}</td><td>${h(n?.emitente)}</td><td class="n">${reais(r.valorXml)}</td><td class="n${r.diferenca ? ' aviso' : ''}">${reais(r.diferenca)}</td><td class="mono">${h(n?.chave)}</td></tr>`;
  }).join('') || '<tr><td colspan="13">Nenhuma linha neste filtro.</td></tr>';
  $('#contaRms').textContent = `Mostrando ${inteiro(Math.min(LIMITE_RMS, lista.length))} de ${inteiro(lista.length)} linha(s) neste filtro`;
}

// ---------- outras abas ----------
function desenharNotas() {
  $('#tabNotas thead').innerHTML = `<tr><th>Nota</th><th>Emitente</th><th>UF</th><th>Conferência</th>${
    ['Itens', 'Total da nota', 'Base', 'DIFAL', 'Antec. parcial', 'Antec. total', 'A recolher'].map(t => `<th class="n">${t}</th>`).join('')}<th></th></tr>`;
  $('#tabNotas tbody').innerHTML = notas.map((n, k) => {
    const r = resumir(n.itens), ruins = n.itens.filter(i => i.achados.length).length;
    const a = [...n.achados.map(x => `<div class="${x.erro ? 'erro' : 'aviso'}">${h(x.m)}</div>`), ruins ? `<div class="aviso">${ruins} ${ruins === 1 ? 'item' : 'itens'} com divergência</div>` : ''].join('');
    return `<tr><td><strong>${h(n.nNF)}</strong><small>${dataBr(n.emissao)}</small></td><td>${h(n.emitente)}<small>${h(n.chave)}</small></td><td class="n">${h(n.ufOrigem)} → ${h(n.ufDestino)}</td><td>${a || '<span class="ok">Sem divergência</span>'}</td>
      <td class="n">${r.itens}</td>${[n.vNF, r.base, r.valor[DIFAL], r.valor[PARCIAL], r.valor[TOTAL], r.total].map(v => `<td class="n">${din(v)}</td>`).join('')}
      <td><button data-remover="${k}" aria-label="Remover nota ${h(n.nNF)}">Remover</button></td></tr>`;
  }).join('') || '<tr><td colspan="12">Nenhuma nota importada. Use Adicionar XMLs para começar.</td></tr>';
  const r = resumir(itens());
  $('#tabNotas tfoot').innerHTML = notas.length ? `<tr><td colspan="4">Total</td><td class="n">${r.itens}</td>${
    [notas.reduce((s, n) => s + (n.vNF ?? 0), 0), r.base, r.valor[DIFAL], r.valor[PARCIAL], r.valor[TOTAL], r.total].map(v => `<td class="n">${din(v)}</td>`).join('')}<td></td></tr>` : '';
}
const pendencias = r => [r.semTipo && `${r.semTipo} de ${r.itens} itens sem tipo de cálculo`, r.pendentes && `${r.pendentes} com dado faltando`].filter(Boolean).join(', ');
function desenharAutorizacao() {
  const r = resumir(itens());
  $('#tabAut tbody').innerHTML = [[DIFAL, 'DIFAL'], [PARCIAL, 'Antecipação parcial'], [TOTAL, 'Antecipação total'], [SEM, 'Sem cálculo']]
    .map(([t, nome]) => `<tr><td>${nome}</td><td class="n">${r.qtd[t]}</td><td class="n">${din(r.valor[t])}</td></tr>`).join('');
  $('#tabAut tfoot').innerHTML = `<tr><td>Total a recolher</td><td class="n">${r.qtd[DIFAL] + r.qtd[PARCIAL] + r.qtd[TOTAL]}</td><td class="n">${din(r.total)}</td></tr>`;
  const p = pendencias(r);
  $('#pendFolha').textContent = p ? `Apuração incompleta: ${p}.` : '';
  $('#pendAut').textContent = !notas.length ? 'Nenhuma nota importada.' : p ? 'Há itens pendentes nesta apuração.' : 'Todos os itens estão resolvidos.';
  $('#verPend').hidden = !p;
  $('#metodoAut').textContent = par.metodo;
}
function campos() {
  for (const el of $$('[data-par]')) el.value = typeof par[el.dataset.par] === 'number' ? mostrar(par[el.dataset.par]) : par[el.dataset.par] ?? '';
  for (const el of $$('[data-aut]')) el.value = aut[el.dataset.aut];
}
function tudo() {
  $('#vazio').hidden = notas.length > 0; $('#trabalho').hidden = !notas.length;
  $('#csv').disabled = !notas.length; $('#xlsx').disabled = !notas.length && !relatorio; $('#limpar').hidden = !notas.length && !relatorio;
  conferencia = relatorio && cruzar(relatorio, notas);
  if (aberto && !notas.includes(aberto.nota)) aberto = null;
  filtrar(); desenharTabela(); desenharNotas(); desenharAutorizacao(); desenharRms(); campos();
}

// ---------- eventos ----------
function irPara(aba) {
  for (const b of $$('nav button')) b.dataset.aba === aba ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  for (const s of $$('main > section')) s.hidden = s.id !== aba;
  tudo();
}
$('nav').onclick = e => { if (e.target.dataset.aba) irPara(e.target.dataset.aba); };
const mudarFiltro = f => { filtro = f; limite = PASSO; filtrar(); desenharTabela(); };
$('#verPend').onclick = () => { $('#busca').value = ''; filtro = resumir(itens()).semTipo ? 'semTipo' : 'falta'; irPara('itens'); };
$('#limparFiltro').onclick = () => { $('#busca').value = ''; mudarFiltro('todos'); };
$('#agrupar').onchange = () => mudarFiltro(filtro);
$('#abrir').onclick = () => $('#arquivos').click();
for (const a of $$('[data-escolher]')) a.onclick = () => $(`#${a.dataset.escolher}`).click();
$('#arquivoRms').onchange = async e => { const l = [...e.target.files]; e.target.value = ''; if (l.length) await importarRelatorio(l[0]); };
$('#filtroRms').onchange = $('#buscaRms').oninput = desenharRms;
$('#arquivos').onchange = async e => { const l = [...e.target.files]; e.target.value = ''; await importar(l); };
$('#avisos').onclick = e => { if (e.target.tagName === 'BUTTON') avisar([]); };

let arrasto = 0;
const temArquivo = e => e.dataTransfer?.types.includes('Files');
addEventListener('dragenter', e => { if (temArquivo(e)) { arrasto++; $('#soltar').hidden = false; } });
addEventListener('dragleave', e => { if (temArquivo(e) && --arrasto <= 0) { arrasto = 0; $('#soltar').hidden = true; } });
addEventListener('dragover', e => { if (temArquivo(e)) e.preventDefault(); });
addEventListener('drop', e => { if (!temArquivo(e)) return; e.preventDefault(); arrasto = 0; $('#soltar').hidden = true; receber([...e.dataTransfer.files]); });

$('#filtros').onclick = e => { const b = e.target.closest('button'); if (b) mudarFiltro(b.dataset.filtro); };
$('#busca').oninput = () => { limite = PASSO; filtrar(); desenharTabela(); };
$('#todas').onchange = desenharTabela;
$('#mais').onclick = () => { limite += PASSO; desenharTabela(); };

$('#tabela').addEventListener('change', e => {
  const el = e.target;
  if (el.id === 'selTudo') { for (const i of visiveis) el.checked ? sel.add(i) : sel.delete(i); desenharTabela(); return; }
  if (el.dataset.grupo != null) { for (const i of visiveis) if (chaveGrupo(i) === el.dataset.grupo) el.checked ? sel.add(i) : sel.delete(i); desenharTabela(); return; }
  const tr = el.closest('tr'), it = visiveis[tr?.dataset.k]; if (!it) return;
  if ('sel' in el.dataset) { el.checked ? sel.add(it) : sel.delete(it); tr.classList.toggle('sel', el.checked); marcarGrupo(it); painel(); return; }
  const f = el.dataset.f;
  if (f === 'tipo') definirTipo(it, el.value);
  else { const v = validar(el, f); if (Number.isNaN(v)) return; it[f] = v; }
  sujo = true; recalcular([it]); atualizarLinha(tr, it); painel();
  if (aberto === it) detalhe();
});
function marcarGrupo(it) {
  const g = chaveGrupo(it), c = $$('[data-grupo]').find(x => x.dataset.grupo === g), l = visiveis.filter(x => chaveGrupo(x) === g), n = l.filter(x => sel.has(x)).length;
  c.checked = n === l.length; c.indeterminate = n > 0 && n < l.length;
}
$('#tabela').addEventListener('click', e => { if (e.target.closest('[data-abrir]')) { const i = visiveis[e.target.closest('tr').dataset.k]; abrirItem(i === aberto ? null : i); focarProduto(i); } });
const focarProduto = i => $(`#tabela tr[data-k="${visiveis.indexOf(i)}"] [data-abrir]`)?.focus();
$('#painel').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  if (!b.dataset.ir) { const era = aberto; abrirItem(null); focarProduto(era); return; }
  abrirItem(visiveis[visiveis.indexOf(aberto) + Number(b.dataset.ir)]);
  const novo = $(`#painel [data-ir="${b.dataset.ir}"]`); (novo.disabled ? $('#painel [data-fechar]') : novo).focus();
};
addEventListener('keydown', e => { if (e.key === 'Escape' && aberto) $('#painel [data-fechar]').click(); });
$('#tabela').addEventListener('keydown', e => { // Enter e setas mudam de linha, como no Excel
  if (!['Enter', 'ArrowDown', 'ArrowUp'].includes(e.key) || e.target.tagName !== 'INPUT' || !e.target.dataset.f) return;
  e.preventDefault();
  const lado = e.key === 'ArrowUp' || e.shiftKey ? 'previousElementSibling' : 'nextElementSibling';
  let tr = e.target.closest('tr')[lado], alvo;
  while (tr && !(alvo = tr.querySelector(`[data-f=${e.target.dataset.f}]:enabled`))) tr = tr[lado];
  alvo ? (alvo.focus(), alvo.select()) : e.target.blur();
});

const camposLote = () => { for (const l of $$('#lote [data-campo]')) l.hidden = !usa($('#lote').elements.tipo.value, l.dataset.campo); };
$('#lote select').onchange = camposLote;
$('#lote select').innerHTML = opcoes('').replace('Definir', 'Não alterar');
$('#lote').onsubmit = e => {
  e.preventDefault();
  const f = e.target.elements, novos = {};
  for (const c of ['interna', 'fcp', 'reducao', 'mva']) {
    if (!usa(f.tipo.value, c)) continue;
    const v = validar(f[c], c);
    if (Number.isNaN(v)) { f[c].focus(); return; }
    if (v != null) novos[c] = v;
  }
  if (!f.tipo.value && !Object.keys(novos).length) { f.tipo.focus(); return; }
  const antes = [...sel].map(it => [it, { tipo: it.tipo, interna: it.interna, fcp: it.fcp, reducao: it.reducao, mva: it.mva }]);
  for (const it of sel) { Object.assign(it, novos); if (f.tipo.value) definirTipo(it, f.tipo.value); }
  recalcular([...sel]); sel.clear(); e.target.reset(); camposLote(); sujo = true; tudo();
  recado(`${antes.length} ${antes.length === 1 ? 'item preenchido' : 'itens preenchidos'}`, () => { for (const [it, v] of antes) Object.assign(it, v); recalcular(antes.map(a => a[0])); });
};
$('#mesmoNcm').onclick = () => { const n = new Set([...sel].map(i => i.ncm)); for (const i of itens()) if (n.has(i.ncm)) sel.add(i); desenharTabela(); };
$('#limparSel').onclick = () => { sel.clear(); $('#lote').reset(); camposLote(); desenharTabela(); };

function remover(lista) {
  const antes = notas, autAntes = { ...aut };
  for (const n of lista) for (const i of n.itens) sel.delete(i);
  notas = notas.filter(n => !lista.includes(n));
  if (!notas.length) { sujo = false; Object.assign(aut, { empresa: '', cnpj: '', periodo: '' }); }
  tudo();
  recado(lista.length === 1 ? `Nota ${lista[0].nNF} removida` : `${lista.length} notas removidas`, () => {
    notas = [...antes, ...notas.filter(n => !antes.some(a => a.chave === n.chave))]; Object.assign(aut, autAntes);
  });
}
$('#tabNotas').onclick = e => { const n = notas[e.target.dataset.remover]; if (n) remover([n]); };
$('#limpar').onclick = () => {
  if (!confirm('Limpar os XMLs, o relatório do RMS e tudo o que foi preenchido? Os parâmetros continuam salvos.')) return;
  leitura++; notas = []; relatorio = null; aberto = null; sel.clear(); sujo = false; filtro = 'todos'; limite = PASSO;
  Object.assign(aut, autVazia()); if (ufAuto) par.uf = ''; ufAuto = false;
  $('#busca').value = $('#buscaRms').value = ''; $('#filtroRms').value = 'trabalho'; $('#agrupar').value = 'nota'; $('#todas').checked = false;
  $('#lote').reset(); camposLote(); avisar([]); erroRms(''); $('#recado').hidden = true;
  irPara('itens');
};

document.addEventListener('change', e => {
  const { par: p, aut: a } = e.target.dataset ?? {};
  if (a) { aut[a] = e.target.value; return; }
  if (!p) return;
  if (p === 'interna' || p === 'fcp') { const v = validar(e.target, p); if (Number.isNaN(v)) return; par[p] = v; }
  else par[p] = p === 'uf' ? e.target.value.trim().toUpperCase() : e.target.value;
  if (p === 'uf') ufAuto = false;
  try { localStorage.setItem(CHAVE_PAR, JSON.stringify(ufAuto ? { ...par, uf: '' } : par)); } catch { /* segue sem salvar */ }
  recalcular(itens()); desenharAutorizacao(); campos();
});

function salvar(dados, tipo, nome) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([dados], { type: tipo }));
  a.download = nome;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
function baixar(dados, tipo, ext) {
  salvar(dados, tipo, `autorizacao-fiscal-${aut.data || 'nfe'}.${ext}`);
  if (ext !== 'pdf') sujo = false;
  const p = pendencias(resumir(itens()));
  recado(p ? `Arquivo gerado, mas a apuração está incompleta: ${p}` : 'Arquivo gerado');
}
$('#csv').onclick = () => baixar(gerarCsv(itens()), 'text/csv;charset=utf-8', 'csv');
$('#xlsx').onclick = async () => {
  try {
    const r = await fetch('modelo.xlsx');
    if (!r.ok) throw new Error(`modelo.xlsx não encontrado (${r.status})`);
    baixar(gerarXlsx(new Uint8Array(await r.arrayBuffer()), notas, par, aut, conferencia), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx');
  } catch (e) { avisar([`Não foi possível gerar o Excel: ${e.message}. Use o CSV.`]); }
};
$('#csvSem').onclick = () => {
  const l = conferencia.linhas.filter(r => r.estado === FALTA);
  salvar(gerarCsvSemXml(l), 'text/csv;charset=utf-8', `notas-sem-xml-${relatorio.fim || aut.data}.csv`);
  recado(`Lista gerada com ${inteiro(l.length)} ${l.length === 1 ? 'nota' : 'notas'} sem XML`);
};
$('#pdfAut').onclick = () => { const r = resumir(itens()); baixar(gerarPdf({ aut, par, resumo: r, pendencias: pendencias(r) }), 'application/pdf', 'pdf'); };
$('#imprimir').onclick = () => print();
addEventListener('beforeunload', e => { if (sujo) e.preventDefault(); });
tudo();
