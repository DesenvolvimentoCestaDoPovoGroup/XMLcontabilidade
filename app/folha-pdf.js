// Folha de autorização em PDF (A4), com texto de verdade e as fontes padrão do formato. Sem biblioteca.
import { DIFAL, PARCIAL, TOTAL, SEM } from './calc.js';

// Largura de cada caractere de 32 a 126, em milésimos do corpo (Helvetica e Helvetica-Bold).
const L = {
  F1: '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584',
  F2: '278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584',
};
for (const f in L) L[f] = L[f].split(' ').map(Number);
const ESPECIAIS = { '€': 128, '…': 133, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151 };
const codigo = c => ESPECIAIS[c] ?? (c.codePointAt(0) < 256 ? c.codePointAt(0) : 63);
const largura = (t, f, corpo) => [...t].reduce((s, c) => s + (L[f][c.normalize('NFD').charCodeAt(0) - 32] ?? 600), 0) * corpo / 1000;

export function quebrar(texto, f, corpo, max) {
  const linhas = [];
  for (const paragrafo of String(texto).split(/\r?\n/)) {
    let linha = '';
    for (let p of paragrafo.split(/\s+/)) {
      if (linha && largura(`${linha} ${p}`, f, corpo) > max) { linhas.push(linha); linha = ''; }
      while (largura(p, f, corpo) > max) { let n = p.length - 1; while (n > 1 && largura(p.slice(0, n), f, corpo) > max) n--; linhas.push(p.slice(0, n)); p = p.slice(n); }
      linha = linha ? `${linha} ${p}` : p;
    }
    linhas.push(linha);
  }
  return linhas;
}

export function gerarPdf({ aut, par, resumo, pendencias }) {
  const X = 45, DIR = 550, paginas = [[]];
  let y = 790;
  const op = s => paginas.at(-1).push(s);
  const reservar = altura => { if (y - altura < 45) { paginas.push([]); y = 790; } };
  const escrever = (t, x, { f = 'F1', corpo = 10.5, cor = '0.07 0.09 0.08', direita } = {}) => {
    const s = [...String(t)].map(c => { const n = codigo(c); return n < 32 ? ' ' : '()\\'.includes(c) ? `\\${c}` : String.fromCharCode(n); }).join('');
    op(`BT /${f} ${corpo} Tf ${cor} rg ${(direita ? x - largura(String(t), f, corpo) : x).toFixed(2)} ${y.toFixed(2)} Td (${s}) Tj ET`);
  };
  const traco = (x1, x2, alt, peso = 0.5, cor = '0.8') => op(`${peso} w ${cor} G ${x1} ${alt.toFixed(2)} m ${x2} ${alt.toFixed(2)} l S`);
  const paragrafo = (t, o = {}) => { for (const l of quebrar(t, o.f ?? 'F1', o.corpo ?? 10.5, DIR - X)) { reservar(15); escrever(l, X, o); y -= 15; } };
  const din = v => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const suave = { corpo: 9, cor: '0.33 0.37 0.35' };

  escrever('Autorização fiscal: DIFAL e antecipação', X, { f: 'F2', corpo: 17 }); y -= 34;
  const pares = [['Empresa / filial', aut.empresa], ['Período de apuração', aut.periodo], ['CNPJ', aut.cnpj], ['UF de destino', par.uf],
    ['Responsável pela apuração', par.responsavel], ['Data da apuração', (aut.data ?? '').split('-').reverse().join('/')], ['Aprovador fiscal', par.aprovador], ['Método DIFAL', par.metodo]];
  for (let i = 0; i < pares.length; i += 2) {
    const colunas = [pares[i], pares[i + 1]].map(([r, v]) => [r, quebrar(v || '', 'F1', 10.5, 238)]);
    colunas.forEach(([r], k) => escrever(r, k ? 310 : X, suave));
    const topo = y - 14, linhas = Math.max(...colunas.map(c => c[1].length));
    colunas.forEach(([, ls], k) => ls.forEach((l, n) => { y = topo - n * 13; escrever(l, k ? 310 : X); }));
    y = topo - (linhas - 1) * 13 - 6;
    traco(X, 283, y); traco(310, DIR, y); y -= 18;
  }

  y -= 12;
  escrever('Tipo de cálculo', X, suave); escrever('Itens', 380, { ...suave, direita: true }); escrever('Valor a recolher (R$)', DIR, { ...suave, direita: true });
  y -= 7; traco(X, DIR, y); y -= 16;
  for (const [t, nome] of [[DIFAL, 'DIFAL'], [PARCIAL, 'Antecipação parcial'], [TOTAL, 'Antecipação total'], [SEM, 'Sem cálculo']]) {
    escrever(nome, X); escrever(resumo.qtd[t], 380, { direita: true }); escrever(din(resumo.valor[t]), DIR, { direita: true });
    y -= 7; traco(X, DIR, y); y -= 16;
  }
  traco(X, DIR, y + 16, 1.2, '0.07'); y -= 3;
  const forte = { f: 'F2', corpo: 13 };
  escrever('Total a recolher', X, forte); escrever(resumo.qtd[DIFAL] + resumo.qtd[PARCIAL] + resumo.qtd[TOTAL], 380, { ...forte, direita: true }); escrever(din(resumo.total), DIR, { ...forte, direita: true });
  y -= 28;
  if (pendencias) { paragrafo(`Apuração incompleta: ${pendencias}.`, { f: 'F2', cor: '0.49 0.29 0' }); y -= 6; }

  escrever('Observações, fundamento legal, guia e vencimento', X, suave); y -= 16;
  if (aut.obs?.trim()) paragrafo(aut.obs.trim()); else y -= 30;
  y -= 12;
  paragrafo('Declaro que os valores acima foram apurados a partir dos XML das NF-e listadas e conferidos quanto a enquadramento, alíquota interna, FCP, redução de base, MVA/pauta e crédito admitido, conforme a legislação da UF de destino.');
  reservar(90); y -= 55;
  traco(X, 283, y, 0.7, '0.07'); traco(310, DIR, y, 0.7, '0.07'); y -= 14;
  escrever('Apurado por', X); escrever('Autorizado por', 310); y -= 16;
  escrever('Data ____/____/________', X); escrever('Data ____/____/________', 310);

  const n = paginas.length, objetos = [
    '<< /Type /Catalog /Pages 2 0 R /Lang (pt-BR) >>',
    `<< /Type /Pages /Count ${n} /Kids [${paginas.map((_, i) => `${6 + i * 2} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    '<< /Title (Autoriza\xe7\xe3o fiscal: DIFAL e antecipa\xe7\xe3o) >>',
  ];
  paginas.forEach((p, i) => {
    const c = p.join('\n');
    objetos.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${7 + i * 2} 0 R >>`,
      `<< /Length ${c.length} >>\nstream\n${c}\nendstream`);
  });
  let pdf = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const pos = objetos.map((o, i) => { const k = pdf.length; pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; return k; }), xref = pdf.length;
  pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n${pos.map(k => `${String(k).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Uint8Array.from(pdf, c => c.charCodeAt(0));
}
