// Leitura do relatório de entradas do RMS (PDF, Excel ou CSV). Valores sempre em centavos inteiros.

export const semAcento = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const cabecalho = s => semAcento(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** "1.234,56", "1234,56", "1234.56", "R$ 1.234,56" ou número → centavos. Formato ambíguo devolve null. */
export function centavos(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 100) : null;
  let t = String(v ?? '').replace(/R\$|\s/g, '');
  const negativo = /^-|-$|^\(.*\)$/.test(t);
  t = t.replace(/^[-(]|[-)]$/g, '');
  if (!/^\d[\d.,]*$/.test(t)) return null;
  const decimal = t.match(/[.,](\d{1,2})$/);
  const inteiro = decimal ? t.slice(0, decimal.index) : t;
  if (!/^\d+$|^\d{1,3}([.,]\d{3})+$/.test(inteiro)) return null;
  const milhar = inteiro.match(/[.,]/g);
  if (milhar && (new Set(milhar).size > 1 || (decimal && milhar[0] === decimal[0][0]))) return null;
  if (!decimal && milhar?.[0] === ',') return null; // "1,234": decimal de 3 casas ou milhar americano?
  const c = Number(inteiro.replace(/[.,]/g, '')) * 100 + Number((decimal?.[1] ?? '').padEnd(2, '0'));
  return negativo ? -c : c;
}

/** dd/mm/aa, dd/mm/aaaa, aaaa-mm-dd ou número serial do Excel → aaaa-mm-dd. */
export function dataIso(v) {
  if (typeof v === 'number') return v > 20000 && v < 80000 ? new Date((Math.floor(v) - 25569) * 864e5).toISOString().slice(0, 10) : '';
  const t = String(v ?? '').trim();
  let m = t.match(/^(\d{4})-(\d\d)-(\d\d)/);
  if (m) return m[0];
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})\b/);
  return m ? `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : '';
}

const texto = v => String(v ?? '').replace(/\s+/g, ' ').trim();
// agenda, origem, nota, série (pode faltar), data, situação (pode faltar), destino, valor, razão
const LINHA = /^(\d+) (\d+-\d) (\d+) (?:(\S{1,3}) )?(\d\d\/\d\d\/\d{2,4}) (?:(.*?) )?(\d+-\d) (-?[\d.]+,\d(?:\d| \d(?= |$))-?)(?: (.*))?$/;
const TOTAL = /^(?:valor das notas fiscais|total(?: geral)?|valor total)\b[^\d]*([\d.,\s]+)$/i;

export function lerLinhaTexto(t) {
  const m = texto(t).match(LINHA);
  if (!m) return null;
  const valor = centavos(m[8]);
  return valor == null ? null : { agenda: m[1], origem: m[2], nota: m[3], serie: m[4] ?? '', data: dataIso(m[5]), situacao: m[6] ?? '', destino: m[7], valor, razao: m[9] ?? '', chave: '' };
}

function deLinhasDeTexto(linhas) {
  const r = { notas: [], totalImpresso: null, naoLidas: 0 };
  for (const l of linhas) {
    const t = texto(l), nota = lerLinhaTexto(t);
    if (nota) { r.notas.push(nota); continue; }
    const total = semAcento(t).match(TOTAL);
    if (total) r.totalImpresso = centavos(total[1]) ?? r.totalImpresso;
    else if (/\d\d\/\d\d\/\d{2,4}.*\d,\d\d\b/.test(t)) r.naoLidas++; // parece nota, mas não foi entendida
  }
  return r;
}

/** Junta em linhas os pedaços de texto do PDF, pela posição na página. */
export function linhasDaPagina(itens) {
  const linhas = [];
  for (const i of itens) {
    if (!i.str.trim()) continue;
    const x = i.transform[4], y = i.transform[5];
    let l = linhas.find(k => Math.abs(k.y - y) < 3);
    if (!l) linhas.push(l = { y, p: [] });
    l.p.push([x, i.str]);
  }
  return linhas.sort((a, b) => b.y - a.y).map(l => l.p.sort((a, b) => a[0] - b[0]).map(p => p[1]).join(' '));
}

const COLUNAS = {
  nota: ['nota', 'nf', 'n nota', 'no nota', 'num nota', 'numero nota', 'numero da nota', 'nota fiscal', 'n nf', 'no nf', 'numero nf', 'nro nota'],
  valor: ['valor', 'valor total', 'valor nota', 'valor da nota', 'valor nf', 'vl nota', 'vlr nota', 'valor contabil', 'valor r'],
  serie: ['serie', 'ser', 'serie nota', 'serie nf'],
  razao: ['razao social', 'razao', 'fornecedor', 'emitente', 'nome', 'nome fornecedor'],
  data: ['dta agenda', 'data agenda', 'dt agenda', 'data da agenda', 'data', 'data entrada', 'dta entrada', 'dt entrada'],
  origem: ['origem', 'cod origem'], destino: ['destino', 'cod destino', 'filial', 'loja'],
  situacao: ['situacao', 'status'], agenda: ['agenda'],
  chave: ['chave de acesso', 'chave acesso', 'chave', 'chave nfe', 'chave nf e', 'chave da nota'],
};

/** Planilha ou CSV já em matriz: com cabeçalho reconhecível ou com o texto cru do relatório. */
export function deMatriz(matriz) {
  let mapa = null, topo = -1;
  for (let i = 0; i < Math.min(matriz.length, 60) && !mapa; i++) {
    const nomes = matriz[i].map(cabecalho), m = {};
    for (const [campo, aliases] of Object.entries(COLUNAS)) for (const a of aliases) {
      const k = nomes.indexOf(a);
      if (k >= 0) { m[campo] = k; break; }
    }
    if (m.nota != null && m.valor != null) { mapa = m; topo = i; }
  }
  const comoTexto = () => deLinhasDeTexto(matriz.map(l => l.filter(c => texto(c) !== '').map(c => texto(c)).join(' ')));
  if (!mapa) return comoTexto();
  const r = { notas: [], totalImpresso: null, naoLidas: 0, semSerie: mapa.serie == null, semRazao: mapa.razao == null };
  for (const l of matriz.slice(topo + 1)) {
    const v = campo => (mapa[campo] == null ? '' : l[mapa[campo]] ?? '');
    const nota = texto(v('nota')).replace(/^(\d{1,3}(?:\.\d{3})+)$/, x => x.replace(/\./g, '')), valor = centavos(v('valor'));
    if (/^\d+$/.test(nota)) {
      if (valor == null) { r.naoLidas++; continue; }
      r.notas.push({ agenda: texto(v('agenda')), origem: texto(v('origem')), nota, serie: texto(v('serie')), data: dataIso(v('data')), situacao: texto(v('situacao')),
        destino: texto(v('destino')), valor, razao: texto(v('razao')), chave: texto(v('chave')).replace(/[\s.\-/]/g, '').toUpperCase() });
    } else if (l.some(c => /^(valor das notas|total)/i.test(semAcento(texto(c))))) {
      const n = l.map(centavos).filter(x => x != null);
      if (n.length) r.totalImpresso = n.at(-1);
    }
  }
  if (r.notas.length) return r;
  const t = comoTexto(); // cabeçalho em colunas, linhas em texto corrido
  return t.notas.length ? t : r;
}

export function matrizCsv(conteudo) {
  const t = conteudo.replace(/^\ufeff/, '').replace(/^sep=.\r?\n/i, '');
  const conta = s => t.split(/\r?\n/, 40).reduce((n, l) => n + l.split(s).length - 1, 0);
  // vírgula só separa se não houver ; nem tabulação: no Brasil ela é decimal
  const sep = conta(';') ? ';' : conta('\t') ? '\t' : ',';
  const linhas = [];
  let linha = [], campo = '', aspas = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (aspas) { if (c !== '"') campo += c; else if (t[i + 1] === '"') { campo += '"'; i++; } else aspas = false; }
    else if (c === '"' && campo === '') aspas = true;
    else if (c === sep) { linha.push(campo); campo = ''; }
    else if (c === '\n') { linha.push(campo.replace(/\r$/, '')); linhas.push(linha); linha = []; campo = ''; }
    else campo += c;
  }
  if (campo || linha.length) { linha.push(campo); linhas.push(linha); }
  return linhas.map(l => l.map(c => c.replace(/^="?(.*?)"?$/, '$1'))); // ="0123" vira 0123
}

async function lerPdf(bytes, andamento) {
  let pdfjs;
  try { pdfjs = await import('./vendor/pdf.js'); } catch { throw new Error('não consegui carregar o leitor de PDF; recarregue a página ou exporte o relatório em Excel ou CSV'); }
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.js', import.meta.url).href;
  const tarefa = pdfjs.getDocument({ data: bytes, verbosity: 0 });
  try {
    const doc = await tarefa.promise, linhas = [];
    for (let p = 1; p <= doc.numPages; p++) {
      andamento?.(`página ${p} de ${doc.numPages}`);
      linhas.push(...linhasDaPagina((await (await doc.getPage(p)).getTextContent()).items));
    }
    if (!linhas.length) throw new Error('o PDF não tem texto, parece uma imagem digitalizada; exporte o relatório de novo pelo RMS, em Excel ou CSV');
    return deLinhasDeTexto(linhas);
  } catch (e) {
    if (e?.name === 'PasswordException') throw new Error('o PDF está protegido por senha');
    if (/InvalidPDF|MissingPDF|FormatError|UnknownError/.test(e?.name)) throw new Error('o PDF está corrompido ou não é um PDF');
    throw e;
  } finally { tarefa.destroy(); }
}

let excel;
const carregarExcel = () => (excel ??= new Promise((ok, erro) => {
  const s = document.createElement('script');
  s.src = new URL('./vendor/xlsx.js', import.meta.url).href;
  s.onload = () => ok(globalThis.XLSX);
  s.onerror = () => { excel = null; s.remove(); erro(new Error('não consegui carregar o leitor de Excel; recarregue a página ou exporte o relatório em CSV')); };
  document.head.append(s);
}));

export function deExcel(XLSX, bytes) {
  let pasta;
  try { pasta = XLSX.read(bytes, { type: 'array', cellDates: false }); } catch { throw new Error('a planilha está corrompida ou não é um arquivo do Excel'); }
  let melhor = { notas: [], totalImpresso: null, naoLidas: 0 };
  for (const nome of pasta.SheetNames) {
    const r = deMatriz(XLSX.utils.sheet_to_json(pasta.Sheets[nome], { header: 1, raw: true, defval: '' }));
    if (r.notas.length > melhor.notas.length) melhor = r;
  }
  return melhor;
}

/** Lê o arquivo inteiro ou lança um erro com o motivo; nunca devolve leitura vazia. */
export async function lerRelatorio(arquivo, andamento) {
  const bytes = new Uint8Array(await arquivo.arrayBuffer());
  let r;
  if (/\.pdf$/i.test(arquivo.name)) r = await lerPdf(bytes, andamento);
  else if (/\.xlsx?$/i.test(arquivo.name)) {
    const zip = bytes[0] === 0x50 && bytes[1] === 0x4b, ole = bytes[0] === 0xd0 && bytes[1] === 0xcf, marcado = bytes[0] === 0x3c || bytes[0] === 0x09;
    if (!zip && !ole && !marcado) throw new Error('a planilha está corrompida ou não é um arquivo do Excel');
    r = deExcel(await carregarExcel(), bytes);
  } else if (/\.(csv|txt)$/i.test(arquivo.name)) {
    let t;
    try { t = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { t = new TextDecoder('windows-1252').decode(bytes); }
    r = deMatriz(matrizCsv(t));
  } else throw new Error('formato não aceito; use PDF, Excel (.xlsx, .xls) ou CSV');
  if (!r.notas.length) throw new Error('não achei linhas de nota neste arquivo; confira se é o relatório de entradas do RMS');
  const datas = r.notas.map(n => n.data).filter(Boolean).sort();
  return { ...r, arquivo: arquivo.name, inicio: datas[0] ?? '', fim: datas.at(-1) ?? '', total: r.notas.reduce((s, n) => s + n.valor, 0) };
}
