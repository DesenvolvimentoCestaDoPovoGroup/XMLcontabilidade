// Cruzamento do relatório do RMS com os XMLs, sempre 1 para 1. Sem tela, sem estado.
import { dvChave } from './nfe.js';
import { semAcento } from './relatorio.js';

export const COM = 'COM XML', FALTA = 'SEM XML', CONFERIR = 'CONFERIR VALOR', FORA = 'XML FORA DO RELATÓRIO';

const semZeros = s => String(s ?? '').trim().toUpperCase().replace(/^0+(?=.)/, '');
const indice = (nota, serie) => `${semZeros(nota)}|${semZeros(serie) || '0'}`;
export const chaveValida = c => /^[0-9A-Z]{44}$/.test(c ?? '') && dvChave(c) === Number(c[43]);

const IGNORAR = new Set(['LTDA', 'LTD', 'LT', 'SA', 'S', 'A', 'ME', 'EPP', 'EIRELI', 'CIA', 'DE', 'DA', 'DO', 'DAS', 'DOS', 'E']);
const palavras = nome => semAcento(nome).toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim().split(' ').filter(p => p && !IGNORAR.has(p));
const abrevia = (curta, longa) => {
  if (longa.startsWith(curta) || curta.startsWith(longa)) return Math.min(curta.length, longa.length) >= 3 || curta === longa;
  if (curta.length < 4 || curta[0] !== longa[0]) return false;
  let k = 0; // AGRPEC em AGROPECUARIA: mesmas letras, na mesma ordem
  for (const c of longa) if (c === curta[k]) k++;
  return k === curta.length;
};

/** 2 = um nome é o começo do outro; 1 = abreviação compatível; 0 = fornecedores diferentes. */
export function semelhanca(noRelatorio, noXml) {
  const a = palavras(noRelatorio), b = palavras(noXml);
  if (!a.length || !b.length) return 0;
  const [curto, longo] = a.length <= b.length ? [a, b] : [b, a];
  const cortado = String(noRelatorio).trim().length >= 28; // o relatório corta perto de 30 letras
  if (curto.every((p, i) => p === longo[i] || (cortado && curto === a && i === a.length - 1 && longo[i].startsWith(p)))) return 2;
  if (!abrevia(a[0], b[0])) return 0;
  let achadas = 0, j = 0;
  for (const p of a) { const k = b.findIndex((q, i) => i >= j && abrevia(p, q)); if (k >= 0) { achadas++; j = k + 1; } }
  return achadas >= Math.ceil(a.length * 0.75) ? 1 : 0;
}
const fornecedor = (linha, x) => Math.max(semelhanca(linha.razao, x.nota.emitente), semelhanca(linha.razao, x.nota.fantasia ?? ''));

export function cruzar(relatorio, notas) {
  const xmls = notas.map(nota => ({ nota, valor: nota.vNF == null ? null : Math.round(nota.vNF * 100), usado: false, candidato: false }));
  const porIndice = new Map(), porChave = new Map(xmls.map(x => [x.nota.chave, x]));
  for (const x of xmls) { const k = indice(x.nota.nNF, x.nota.serie); porIndice.has(k) ? porIndice.get(k).push(x) : porIndice.set(k, [x]); }
  const linhas = relatorio.notas.map(linha => ({ estado: null, linha, nota: null, valorXml: null, diferenca: null, motivo: '' }));
  const fechar = (r, estado, x, motivo = '') => {
    Object.assign(r, { estado, motivo });
    if (!x) return;
    r.nota = x.nota; r.valorXml = x.valor; r.diferenca = x.valor == null ? null : r.linha.valor - x.valor;
    if (estado === COM) x.usado = true; else x.candidato = true;
  };

  // 1. Chave válida no relatório decide sozinha, sem heurística.
  const vezes = new Map();
  for (const r of linhas) if (chaveValida(r.linha.chave)) vezes.set(r.linha.chave, (vezes.get(r.linha.chave) ?? 0) + 1);
  for (const r of linhas) {
    if (!vezes.has(r.linha.chave)) continue;
    const x = porChave.get(r.linha.chave);
    if (!x) fechar(r, FALTA);
    else if (vezes.get(r.linha.chave) > 1) fechar(r, CONFERIR, x, `A mesma chave aparece em ${vezes.get(r.linha.chave)} linhas do relatório`);
    else if (x.valor !== r.linha.valor) fechar(r, CONFERIR, x, 'A chave confere, mas o valor é diferente');
    else fechar(r, COM, x, 'Casado pela chave');
  }
  // XML já ligado a uma chave não disputa as linhas sem chave.
  const livre = x => !x.usado && !x.candidato;

  // 2. nota + série + valor + fornecedor: só fecha quando linha e XML têm um único par possível.
  const candidatosDe = r => (relatorio.semSerie
    ? xmls.filter(x => semZeros(x.nota.nNF) === semZeros(r.linha.nota)) : porIndice.get(indice(r.linha.nota, r.linha.serie)) ?? []).filter(livre);
  let pares = [];
  for (const r of linhas) if (!r.estado) for (const x of candidatosDe(r)) pares.push({ r, x, nome: relatorio.semRazao ? 0 : fornecedor(r.linha, x), exato: x.valor === r.linha.valor });
  const abertos = () => pares.filter(p => !p.r.estado && !p.x.usado);
  if (!relatorio.semSerie && !relatorio.semRazao) {
    for (const minimo of [2, 1]) for (let mudou = true; mudou;) {
      mudou = false;
      const lista = abertos().filter(p => p.exato && p.nome >= minimo), nr = new Map(), nx = new Map();
      for (const p of lista) { nr.set(p.r, (nr.get(p.r) ?? 0) + 1); nx.set(p.x, (nx.get(p.x) ?? 0) + 1); }
      for (const p of lista) if (nr.get(p.r) === 1 && nx.get(p.x) === 1) { fechar(p.r, COM, p.x); mudou = true; }
    }
  }

  // 3. O que sobrou: explica por que não fechou, sem escolher em silêncio.
  const porLinha = new Map();
  for (const p of abertos()) porLinha.has(p.r) ? porLinha.get(p.r).push(p) : porLinha.set(p.r, [p]);
  const disputa = x => [...porLinha.values()].filter(l => l.some(p => p.x === x && p.exato && p.nome)).length;
  for (const r of linhas) {
    if (r.estado) continue;
    const semColuna = relatorio.semSerie || relatorio.semRazao;
    const lista = (porLinha.get(r) ?? []).filter(p => p.nome || p.exato || relatorio.semRazao)
      .sort((a, b) => b.exato - a.exato || b.nome - a.nome || Math.abs(a.x.valor - r.linha.valor) - Math.abs(b.x.valor - r.linha.valor));
    if (!lista.length) { fechar(r, FALTA); continue; }
    const p = lista[0], iguais = lista.filter(q => q.exato && q.nome).length;
    let motivo;
    if (p.x.valor == null) motivo = 'O XML não traz o valor total da nota';
    else if (!p.exato) motivo = lista.length > 1 ? `Valor diferente em ${lista.length} XMLs possíveis; mostrando o mais próximo` : 'Mesma nota, série e fornecedor, com valor diferente';
    else if (semColuna) motivo = `O relatório não tem a coluna ${relatorio.semSerie ? 'Série' : 'Razão Social'}; nota e valor conferem`;
    else if (!p.nome) motivo = 'Mesma nota, série e valor, mas o fornecedor não parece o mesmo';
    else if (iguais > 1) motivo = `${iguais} XMLs servem igualmente para esta linha`;
    else motivo = `${disputa(p.x)} linhas do relatório disputam o mesmo XML`;
    fechar(r, CONFERIR, p.x, motivo);
  }

  const fora = xmls.filter(livre).map(x => ({ estado: FORA, linha: null, nota: x.nota, valorXml: x.valor, diferenca: null, motivo: 'Outro período, nota não lançada ou arquivo errado' }));
  const conta = e => linhas.filter(r => r.estado === e).length;
  return { linhas, fora, total: linhas.length, com: conta(COM), sem: conta(FALTA), conferir: conta(CONFERIR),
    valorSem: linhas.reduce((s, r) => s + (r.estado === FALTA ? r.linha.valor : 0), 0) };
}
