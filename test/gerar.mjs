// Gera uma planilha com casos fictícios para conferir, no Excel, as fórmulas contra o calc.js.
// uso: node test/gerar.mjs saida.xlsx esperado.json [quantidade]
import { readFileSync, writeFileSync } from 'node:fs';
import { gerarXlsx } from '../app/planilha.js';
import { calcular, resumir, DIFAL, PARCIAL, TOTAL, SEM } from '../app/calc.js';
const [, , saida, esperado, qtd = '40', metodo = 'Base dupla', den = 'Sim'] = process.argv;
const par = { metodo, fcpNoDenominador: den, uf: 'PA', interna: 19, fcp: 1, responsavel: 'A & B', aprovador: '' };
const base = { vDesc: 0, vFrete: 0, vSeg: 0, vOutro: 0, vIPI: 0, pICMS: 7, vICMS: 70, vProd: 1000, interna: 19, fcp: null, reducao: null, mva: null, credito: null };
const casos = [
  { tipo: DIFAL, fcp: 2 }, { tipo: PARCIAL }, { tipo: TOTAL, mva: 40 }, // os 3 exemplos do modelo
  { tipo: TOTAL, mva: 140 }, { tipo: TOTAL, mva: 100 }, { tipo: DIFAL, fcp: 1 }, { tipo: DIFAL, interna: null },
  { tipo: DIFAL, pICMS: null, vICMS: null }, { tipo: TOTAL, mva: null }, { tipo: TOTAL, mva: 30, pICMS: null },
  { tipo: PARCIAL, reducao: 33.33, credito: 12.34 }, { tipo: SEM }, { tipo: '' }, { tipo: PARCIAL, vICMS: 900 },
  { tipo: DIFAL, vDesc: 50, vFrete: 20, vSeg: 3, vOutro: 1.5, vIPI: 100, interna: 20.5, pICMS: 12, vICMS: 120 },
];
const N = Number(qtd), notas = [];
for (let k = 0; k * 4 < N; k++) {
  // mesmos 25 primeiros dígitos: caso em que o SUMIF do modelo mistura notas
  const n = { chave: '2926129999999900019155001' + String(k + 1).padStart(19, '0'), nNF: String(k + 1), serie: '1', emissao: '2026-12-15',
    emitente: 'Fornecedor <Teste> & Cia', docEmit: '99999999000191', ufOrigem: 'SP', destinatario: 'Filial', docDest: '11111111000111', ufDestino: 'PA' };
  n.itens = Array.from({ length: Math.min(4, N - k * 4) }, (_, j) => {
    const it = { ...base, ...casos[(k * 4 + j) % casos.length], nota: n, nItem: j + 1, codigo: '000' + j, descricao: 'Produto', ncm: '22030000', cest: '', cfop: '6102', cst: '00', unidade: 'UN', qtd: 10, vUnit: 100, vBC: 1000, vBCST: null, pICMSST: null, vICMSST: null };
    it.calc = calcular(it, par); return it;
  });
  notas.push(n);
}
const itens = notas.flatMap(n => n.itens);
writeFileSync(saida, gerarXlsx(new Uint8Array(readFileSync(new URL('../app/modelo.xlsx', import.meta.url))), notas, par, { empresa: 'Filial', cnpj: '', periodo: '12/2026', data: '2026-12-23', obs: 'teste' }));
writeFileSync(esperado, JSON.stringify({ itens: itens.map(i => i.calc), notas: notas.map(n => resumir(n.itens)), total: resumir(itens).total }));
console.log(itens.length, 'itens', notas.length, 'notas');
