import { unzipSync } from './vendor/fflate.js';
import { lerNota, decodificar, formatarDoc } from './nfe.js';
import { calcular, resumir, TIPOS, DIFAL, PARCIAL, TOTAL, SEM } from './calc.js';
import { gerarXlsx, gerarCsv } from './planilha.js';

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const h = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const casas = (v, min, max = min) => (v == null ? '' : v.toLocaleString('pt-BR', { minimumFractionDigits: min, maximumFractionDigits: max }));
const din = v => casas(v, 2), porc = v => (v == null ? '' : casas(v, 0, 4) + '%');
const dataBr = iso => iso.split('-').reverse().join('/');
const PASSO = 300, CHAVE_PAR = 'conferencia-nfe-parametros';

let notas = [], visiveis = [], limite = PASSO, filtro = 'todos', sujo = false;
const sel = new Set();
const par = { metodo: 'Base dupla', fcpNoDenominador: 'Sim', uf: '', interna: null, fcp: null, responsavel: '', aprovador: '' };
try { Object.assign(par, JSON.parse(localStorage.getItem(CHAVE_PAR) ?? '{}')); } catch { /* armazenamento bloqueado */ }
const hoje = new Date();
const aut = { empresa: '', cnpj: '', periodo: '', obs: '',
  data: `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}` };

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
async function importar(arquivos) {
  const problemas = [], entradas = [];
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
    par.uf ||= notas[0].ufDestino;
    const d = new Set(notas.map(n => n.docDest));
    if (d.size === 1) { aut.empresa ||= notas[0].destinatario; aut.cnpj ||= formatarDoc(notas[0].docDest); }
    if (!aut.periodo) {
      const m = [...new Set(notas.map(n => n.emissao.slice(0, 7)))].sort().map(x => x.split('-').reverse().join('/'));
      aut.periodo = m.length > 1 ? `${m[0]} a ${m.at(-1)}` : m[0];
    }
  }
  avisar(problemas);
  tudo();
}
function avisar(lista) {
  const a = $('#avisos');
  a.hidden = !lista.length;
  a.innerHTML = lista.length ? `<ul>${lista.map(p => `<li>${h(p)}</li>`).join('')}</ul><button>Fechar</button>` : '';
}

// ---------- tabela de itens ----------
const achados = it => [...it.achados, ...it.nota.achados.map(a => ({ ...a, m: `Nota: ${a.m}` }))];
const COL = [ // id, título, conteúdo, classe, essencial
  ['chave', 'Chave NF-e', i => h(i.nota.chave)], ['serie', 'Série', i => h(i.nota.serie)], ['emissao', 'Emissão', i => dataBr(i.nota.emissao)],
  ['emit', 'Emitente', i => h(i.nota.emitente)], ['cnpjE', 'CNPJ emitente', i => h(formatarDoc(i.nota.docEmit))], ['ufo', 'UF origem', i => h(i.nota.ufOrigem)],
  ['dest', 'Destinatário', i => h(i.nota.destinatario)], ['cnpjD', 'CNPJ destinatário', i => h(formatarDoc(i.nota.docDest))], ['ufd', 'UF destino', i => h(i.nota.ufDestino)],
  ['codigo', 'Código', i => h(i.codigo), '', 1], ['ncm', 'NCM', i => h(i.ncm), '', 1], ['cest', 'CEST', i => h(i.cest)], ['cfop', 'CFOP', i => h(i.cfop), '', 1],
  ['cst', 'CST', i => h(i.cst), '', 1], ['un', 'Un.', i => h(i.unidade)], ['qtd', 'Qtd', i => casas(i.qtd, 0, 4), 'n', 1], ['vUnit', 'Unitário', i => casas(i.vUnit, 2, 4), 'n', 1],
  ['vProd', 'vProd', i => din(i.vProd), 'n', 1], ['vDesc', 'vDesc', i => din(i.vDesc), 'n'], ['vFrete', 'vFrete', i => din(i.vFrete), 'n'], ['vSeg', 'vSeg', i => din(i.vSeg), 'n'],
  ['vOutro', 'vOutro', i => din(i.vOutro), 'n'], ['vIPI', 'vIPI', i => din(i.vIPI), 'n'], ['vBC', 'vBC ICMS', i => din(i.vBC), 'n'],
  ['pICMS', 'pICMS', i => (i.pICMSdoXml ? porc(i.pICMS) : campo(i, 'pICMS', 'pICMS interestadual')), i => (i.pICMSdoXml ? 'n' : 'p'), 1],
  ['vICMS', 'vICMS origem', i => din(i.vICMS), 'n', 1], ['vBCST', 'vBC ST', i => din(i.vBCST), 'n'], ['pST', 'pICMS ST', i => porc(i.pICMSST), 'n'], ['vST', 'vICMS ST', i => din(i.vICMSST), 'n'],
  ['tipo', 'Tipo de cálculo', i => `<select data-f="tipo" aria-label="Tipo de cálculo, item ${i.nItem}">${opcoes(i.tipo)}</select>`, 'p', 1],
  ['interna', 'Interna %', i => campo(i, 'interna', 'Alíquota interna'), 'p', 1], ['fcp', 'FCP %', i => campo(i, 'fcp', 'FCP'), 'p', 1],
  ['reducao', 'Redução %', i => campo(i, 'reducao', 'Redução de base'), 'p', 1], ['mva', 'MVA %', i => campo(i, 'mva', 'MVA original'), 'p', 1],
  ['credito', 'Crédito ICMS', i => campo(i, 'credito', 'Crédito de ICMS admitido'), 'p', 1],
  ['base', 'Base da operação', i => din(i.calc.base), 'c n', 1], ['mvaAj', 'MVA ajustada', i => (i.calc.mvaAjustada == null ? '' : casas(i.calc.mvaAjustada * 100, 2) + '%'), 'c n', 1],
  ['baseF', 'Base final', i => din(i.calc.baseFinal), 'c n', 1], ['valor', 'A recolher', i => din(i.calc.valor), 'c n valor', 1],
  ['memoria', 'Memória / alerta', i => `<span class="${i.calc.memoria.startsWith('⚠') ? 'aviso' : ''}">${h(i.calc.memoria)}</span>`, 'c', 1],
];
const opcoes = v => ['', ...TIPOS].map(t => `<option value="${t}"${t === v ? ' selected' : ''}>${t ? t[0] + (t === DIFAL ? t.slice(1) : t.slice(1).toLowerCase()) : 'Definir'}</option>`).join('');
const campo = (i, f, rotulo) => `<input data-f="${f}" inputmode="decimal" aria-label="${rotulo}, item ${i.nItem}" value="${mostrar(i[f])}"${f === 'credito' ? ` placeholder="${din(i.vICMS)}"` : ''}>`;
const classe = (c, i) => (typeof c[3] === 'function' ? c[3](i) : c[3] ?? '');
const colunas = () => COL.filter(c => c[4] || $('#todas').checked);

const FILTROS = {
  todos: ['Todos', () => true], semTipo: ['Sem tipo', i => !i.tipo],
  falta: ['Falta dado', i => i.calc.memoria.startsWith('⚠')], diverge: ['Divergência', i => achados(i).length > 0],
};
function filtrar() {
  const q = $('#busca').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  visiveis = itens().filter(i => FILTROS[filtro][1](i) && q.every(p =>
    `${i.nota.nNF} ${i.nota.chave} ${i.nota.emitente} ${i.codigo} ${i.descricao} ${i.ncm} ${i.cfop} ${i.cst}`.toLowerCase().includes(p)));
}
function desenharTabela() {
  const cs = colunas();
  $('#tabela thead').innerHTML = `<tr><th class="f f0"><input type="checkbox" id="selTudo" aria-label="Selecionar todos os itens do filtro"></th>
    <th class="f f1">Nº NF</th><th class="f f2">Item</th><th class="f f3">Descrição</th><th>Conferência</th>${cs.map(c => `<th class="${/\bn\b/.test(c[3]) && typeof c[3] === 'string' ? 'n' : ''}">${c[1]}</th>`).join('')}</tr>`;
  $('#tabela tbody').innerHTML = visiveis.slice(0, limite).map((i, k) => {
    const a = achados(i), msg = a.map(x => x.m).join(' | ');
    return `<tr data-k="${k}" class="${sel.has(i) ? 'sel' : ''}"><td class="f f0"><input type="checkbox" data-sel aria-label="Selecionar item ${i.nItem} da nota ${h(i.nota.nNF)}"${sel.has(i) ? ' checked' : ''}></td>
      <td class="f f1">${h(i.nota.nNF)}</td><td class="f f2">${i.nItem}</td><td class="f f3" title="${h(i.descricao)}">${h(i.descricao)}</td>
      <td class="conf" title="${h(msg)}"><span class="${!a.length ? 'ok' : a.some(x => x.erro) ? 'erro' : 'aviso'}">${h(msg) || 'Sem divergência'}</span></td>
      ${cs.map(c => `<td data-c="${c[0]}" class="${classe(c, i)}">${c[2](i)}</td>`).join('')}</tr>`;
  }).join('');
  $('#semResultado').hidden = visiveis.length > 0;
  $('#mais').hidden = visiveis.length <= limite;
  $('#mais').textContent = `Mostrar mais (${visiveis.length - limite} restantes)`;
  painel();
}
function atualizarLinha(tr, it) {
  for (const id of ['base', 'mvaAj', 'baseF', 'valor', 'memoria']) {
    const td = tr.querySelector(`[data-c=${id}]`), c = COL.find(x => x[0] === id);
    td.innerHTML = c[2](it);
  }
  for (const el of tr.querySelectorAll('[data-f]')) {
    if (el.getAttribute('aria-invalid') === 'true') continue;
    el.value = el.dataset.f === 'tipo' ? it.tipo : mostrar(it[el.dataset.f]);
  }
}
function painel() {
  const todos = itens(), r = resumir(todos);
  $('.filtros').innerHTML = Object.entries(FILTROS).map(([k, [nome, f]]) =>
    `<button data-filtro="${k}" aria-pressed="${k === filtro}">${nome} ${todos.filter(f).length}</button>`).join('');
  $('#soma').innerHTML = `${notas.length} ${notas.length === 1 ? 'nota' : 'notas'}, base ${din(r.base)}, <b>a recolher ${din(r.total)}</b>`;
  $('#lote').hidden = !sel.size;
  $('#qtdSel').textContent = `${sel.size} ${sel.size === 1 ? 'selecionado' : 'selecionados'}`;
  const t = $('#selTudo');
  if (t) {
    const n = visiveis.filter(i => sel.has(i)).length;
    t.checked = n > 0 && n === visiveis.length; t.indeterminate = n > 0 && n < visiveis.length;
  }
}
/** Ao definir o tipo, traz a alíquota/FCP padrão se o item ainda não tem e vai para a UF dos parâmetros. */
function definirTipo(it, tipo) {
  it.tipo = tipo;
  if (!tipo || tipo === SEM || (par.uf && par.uf !== it.nota.ufDestino)) return;
  it.interna ??= par.interna;
  if (tipo === DIFAL) it.fcp ??= par.fcp;
}

// ---------- outras abas ----------
function desenharNotas() {
  $('#tabNotas thead').innerHTML = `<tr>${['Nº NF', 'Emissão', 'Emitente', 'UF', 'Conferência'].map(t => `<th>${t}</th>`).join('')}${
    ['Itens', 'Total da nota', 'Base operação', 'DIFAL', 'Antec. parcial', 'Antec. total', 'A recolher'].map(t => `<th class="n">${t}</th>`).join('')}<th>Chave</th><th></th></tr>`;
  $('#tabNotas tbody').innerHTML = notas.map((n, k) => {
    const r = resumir(n.itens), ruins = n.itens.filter(i => i.achados.length).length;
    const a = [...n.achados.map(x => `<div class="${x.erro ? 'erro' : 'aviso'}">${h(x.m)}</div>`), ruins ? `<div class="aviso">${ruins} ${ruins === 1 ? 'item' : 'itens'} com divergência</div>` : ''].join('');
    return `<tr><td>${h(n.nNF)}</td><td>${dataBr(n.emissao)}</td><td>${h(n.emitente)}</td><td>${h(n.ufOrigem)} → ${h(n.ufDestino)}</td><td>${a || 'Sem divergência'}</td>
      <td class="n">${r.itens}</td>${[n.vNF, r.base, r.valor[DIFAL], r.valor[PARCIAL], r.valor[TOTAL], r.total].map(v => `<td class="n">${din(v)}</td>`).join('')}
      <td class="chave">${h(n.chave)}</td><td><button data-remover="${k}" aria-label="Remover nota ${h(n.nNF)}">Remover</button></td></tr>`;
  }).join('') || '<tr><td colspan="14">Nenhuma nota importada.</td></tr>';
  const r = resumir(itens());
  $('#tabNotas tfoot').innerHTML = notas.length ? `<tr><td colspan="5">Total</td><td class="n">${r.itens}</td>${
    [notas.reduce((s, n) => s + (n.vNF ?? 0), 0), r.base, r.valor[DIFAL], r.valor[PARCIAL], r.valor[TOTAL], r.total].map(v => `<td class="n">${din(v)}</td>`).join('')}<td colspan="2"></td></tr>` : '';
  $('#limpar').hidden = !notas.length;
}
function desenharAutorizacao() {
  const r = resumir(itens());
  $('#tabAut tbody').innerHTML = [[DIFAL, 'DIFAL'], [PARCIAL, 'Antecipação parcial'], [TOTAL, 'Antecipação total'], [SEM, 'Sem cálculo']]
    .map(([t, nome]) => `<tr><td>${nome}</td><td class="n">${r.qtd[t]}</td><td class="n">${din(r.valor[t])}</td></tr>`).join('');
  $('#tabAut tfoot').innerHTML = `<tr><td>Total a recolher</td><td class="n">${r.qtd[DIFAL] + r.qtd[PARCIAL] + r.qtd[TOTAL]}</td><td class="n">${din(r.total)}</td></tr>`;
  const p = [r.semTipo && `${r.semTipo} de ${r.itens} itens sem tipo de cálculo`, r.pendentes && `${r.pendentes} com dado faltando`].filter(Boolean);
  $('#pendAut').textContent = p.length ? `Apuração incompleta: ${p.join(', ')}.` : '';
  $('#metodoAut').textContent = par.metodo;
}
function campos() {
  for (const el of $$('[data-par]')) el.value = typeof par[el.dataset.par] === 'number' ? mostrar(par[el.dataset.par]) : par[el.dataset.par] ?? '';
  for (const el of $$('[data-aut]')) el.value = aut[el.dataset.aut];
}
function tudo() {
  $('#vazio').hidden = notas.length > 0; $('#trabalho').hidden = !notas.length;
  $('#xlsx').disabled = $('#csv').disabled = !notas.length;
  filtrar(); desenharTabela(); desenharNotas(); desenharAutorizacao(); campos();
}

// ---------- eventos ----------
$('nav').onclick = e => {
  const aba = e.target.dataset.aba; if (!aba) return;
  for (const b of $$('nav button')) b.toggleAttribute('aria-current', false);
  e.target.setAttribute('aria-current', 'page');
  for (const s of $$('main > section')) s.hidden = s.id !== aba;
  tudo();
};
$('#abrir').onclick = $('#abrir2').onclick = () => $('#arquivos').click();
$('#arquivos').onchange = async e => { const l = [...e.target.files]; e.target.value = ''; await importar(l); };
$('#avisos').onclick = e => { if (e.target.tagName === 'BUTTON') avisar([]); };

let arrasto = 0;
const temArquivo = e => e.dataTransfer?.types.includes('Files');
addEventListener('dragenter', e => { if (temArquivo(e)) { arrasto++; $('#soltar').hidden = false; } });
addEventListener('dragleave', e => { if (temArquivo(e) && --arrasto <= 0) { arrasto = 0; $('#soltar').hidden = true; } });
addEventListener('dragover', e => { if (temArquivo(e)) e.preventDefault(); });
addEventListener('drop', e => { if (!temArquivo(e)) return; e.preventDefault(); arrasto = 0; $('#soltar').hidden = true; importar([...e.dataTransfer.files]); });

$('.filtros').onclick = e => { if (e.target.dataset.filtro) { filtro = e.target.dataset.filtro; limite = PASSO; filtrar(); desenharTabela(); } };
$('#busca').oninput = () => { limite = PASSO; filtrar(); desenharTabela(); };
$('#todas').onchange = desenharTabela;
$('#mais').onclick = () => { limite += PASSO; desenharTabela(); };

$('#tabela').addEventListener('change', e => {
  const el = e.target;
  if (el.id === 'selTudo') { for (const i of visiveis) el.checked ? sel.add(i) : sel.delete(i); desenharTabela(); return; }
  const tr = el.closest('tr'), it = visiveis[tr?.dataset.k]; if (!it) return;
  if ('sel' in el.dataset) { el.checked ? sel.add(it) : sel.delete(it); tr.classList.toggle('sel', el.checked); painel(); return; }
  const f = el.dataset.f;
  if (f === 'tipo') definirTipo(it, el.value);
  else { const v = validar(el, f); if (Number.isNaN(v)) return; it[f] = v; }
  sujo = true; recalcular([it]); atualizarLinha(tr, it); painel();
});
$('#tabela').addEventListener('keydown', e => { // Enter desce uma linha, como no Excel
  if (e.key !== 'Enter' || e.target.tagName !== 'INPUT' || !e.target.dataset.f) return;
  e.preventDefault();
  const irmao = e.target.closest('tr')[e.shiftKey ? 'previousElementSibling' : 'nextElementSibling'];
  const alvo = irmao?.querySelector(`[data-f=${e.target.dataset.f}]`);
  alvo ? (alvo.focus(), alvo.select()) : e.target.blur();
});

$('#lote select').innerHTML = opcoes('').replace('Definir', 'Não alterar');
$('#lote').onsubmit = e => {
  e.preventDefault();
  const f = e.target.elements, novos = {};
  for (const c of ['interna', 'fcp', 'reducao', 'mva']) {
    const v = validar(f[c], c);
    if (Number.isNaN(v)) { f[c].focus(); return; }
    if (v != null) novos[c] = v;
  }
  if (!f.tipo.value && !Object.keys(novos).length) { f.tipo.focus(); return; }
  for (const it of sel) { Object.assign(it, novos); if (f.tipo.value) definirTipo(it, f.tipo.value); }
  recalcular([...sel]); sel.clear(); e.target.reset(); sujo = true; desenharTabela();
};
$('#mesmoNcm').onclick = () => { const n = new Set([...sel].map(i => i.ncm)); for (const i of itens()) if (n.has(i.ncm)) sel.add(i); desenharTabela(); };
$('#limparSel').onclick = () => { sel.clear(); $('#lote').reset(); desenharTabela(); };

const remover = lista => { for (const n of lista) for (const i of n.itens) sel.delete(i); notas = notas.filter(n => !lista.includes(n)); if (!notas.length) { sujo = false; Object.assign(aut, { empresa: '', cnpj: '', periodo: '' }); } tudo(); };
$('#tabNotas').onclick = e => {
  const n = notas[e.target.dataset.remover];
  if (n && (!n.itens.some(i => i.tipo) || confirm(`Remover a nota ${n.nNF}? O que foi preenchido nos itens dela será perdido.`))) remover([n]);
};
$('#limpar').onclick = () => { if (confirm(`Remover ${notas.length} nota(s) e tudo o que foi preenchido?`)) remover(notas); };

document.addEventListener('change', e => {
  const { par: p, aut: a } = e.target.dataset ?? {};
  if (a) { aut[a] = e.target.value; return; }
  if (!p) return;
  if (p === 'interna' || p === 'fcp') { const v = validar(e.target, p); if (Number.isNaN(v)) return; par[p] = v; }
  else par[p] = p === 'uf' ? e.target.value.trim().toUpperCase() : e.target.value;
  try { localStorage.setItem(CHAVE_PAR, JSON.stringify(par)); } catch { /* segue sem salvar */ }
  recalcular(itens()); desenharAutorizacao(); campos();
});

function baixar(dados, tipo, ext) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([dados], { type: tipo }));
  a.download = `autorizacao-fiscal-${aut.data || 'nfe'}.${ext}`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); sujo = false;
}
$('#csv').onclick = () => baixar(gerarCsv(itens()), 'text/csv;charset=utf-8', 'csv');
$('#xlsx').onclick = async () => {
  try {
    const r = await fetch('modelo.xlsx');
    if (!r.ok) throw new Error(`modelo.xlsx não encontrado (${r.status})`);
    baixar(gerarXlsx(new Uint8Array(await r.arrayBuffer()), notas, par, aut), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx');
  } catch (e) { avisar([`Não foi possível gerar o Excel: ${e.message}. Use o CSV.`]); }
};
$('#imprimir').onclick = () => print();
addEventListener('beforeunload', e => { if (sujo) e.preventDefault(); });
tudo();
