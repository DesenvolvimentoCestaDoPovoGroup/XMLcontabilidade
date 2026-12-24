// Testes das funções puras do relatório do RMS, com dados fictícios. uso: node test/rms.mjs
import assert from 'node:assert/strict';
import { centavos, dataIso, lerLinhaTexto, deMatriz, matrizCsv } from '../app/relatorio.js';
import { cruzar, semelhanca, COM, FALTA, CONFERIR } from '../app/cruzamento.js';
import { dvChave } from '../app/nfe.js';

for (const [t, c] of [['30.217,45', 3021745], ['30217,45', 3021745], ['30217.45', 3021745], ['R$ 30.217,45', 3021745], ['1.234,56', 123456], ['1,234.56', 123456],
  ['1.234', 123400], ['12', 1200], ['0,5', 50], [0.29, 29], ['1,234', null], ['1.234.56', null], ['abc', null], ['', null], ['-10,00', -1000]]) {
  assert.equal(centavos(t), c, String(t));
}
assert.equal(dataIso('22/12/26'), '2026-12-22'); assert.equal(dataIso(46378), '2026-12-22');

const l = lerLinhaTexto('1 10020-0 0099 1 22/12/26 333-6 1.250,00 FORNECEDOR A');
assert.deepEqual([l.origem, l.nota, l.serie, l.data, l.situacao, l.destino, l.valor, l.razao], ['10020-0', '0099', '1', '2026-12-22', '', '333-6', 125000, 'FORNECEDOR A']);
assert.equal(lerLinhaTexto('1 10020-0 99 1 22/12/26 CANCELADA 333-6 10,00 X').situacao, 'CANCELADA');
assert.equal(lerLinhaTexto('Valor das Notas Fiscais: 1.234.567,8 9'), null);

const csv = deMatriz(matrizCsv('Nota;SÉRIE;Razão  Social;Valor;Dta Agenda\r\n0123;1;"ALFA; BETA";1.234,56;01/12/2026\r\n\r\nNota;Série;Razão Social;Valor;Dta Agenda\r\n124;1;GAMA;0,07;02/12/2026\r\nTotal;;;1.234,63;'));
assert.deepEqual(csv.notas.map(n => [n.nota, n.valor, n.razao]), [['0123', 123456, 'ALFA; BETA'], ['124', 7, 'GAMA']]);
assert.equal(csv.totalImpresso, 123463);
assert.equal(deMatriz(matrizCsv('a;b\n1;2')).notas.length, 0);

assert.equal(semelhanca('DELTA', 'DELTA RIO VERDE DISTRIBUIDORA DE BEBIDAS LTDA'), 2);
assert.equal(semelhanca('ASSOC AGRPEC FRUT DO VALE-AAFV', 'ASSOCIACAO AGROPECUARIA FRUTICULTORES DO VALE'), 1);
assert.equal(semelhanca('COMERCIAL SAO JOSE', 'COMERCIAL SAO JOAO LTDA'), 0);
assert.equal(semelhanca('Açaí & Cia. S/A', 'ACAI'), 2);

const L = (nota, serie, valor, razao, chave = '') => ({ nota, serie, valor, razao, chave, origem: '1-0', destino: '2-0', data: '2026-12-01', situacao: '', agenda: '1' });
const X = (nNF, serie, vNF, emitente, chave = `x${nNF}${emitente}${vNF}`) => ({ nNF, serie, vNF, emitente, chave });
const roda = (ls, xs) => { const r = cruzar({ notas: ls }, xs); return [r.linhas.map(k => k.estado), r.fora.length, r]; };

// nota + série repetidos: fornecedor e valor desempatam, em qualquer ordem
const reps = [L('7', '1', 1000, 'ALFA'), L('7', '1', 2000, 'BETA'), L('7', '1', 1000, 'GAMA')];
const xs = [X('7', '1', 10, 'GAMA ALIMENTOS LTDA'), X('007', '01', 20, 'BETA SA')];
for (const ordem of [xs, [...xs].reverse()]) assert.deepEqual(roda(reps, ordem).slice(0, 2), [[FALTA, COM, COM], 0]);
// um centavo já não casa
let [e, fora, r] = roda([L('8', '1', 1001, 'ALFA')], [X('8', '1', 10, 'ALFA LTDA')]);
assert.deepEqual([e, fora, r.linhas[0].diferenca], [[CONFERIR], 0, 1]);
// um XML não fecha duas linhas iguais; dois XMLs iguais não fecham uma linha
assert.deepEqual(roda([L('9', '1', 100, 'ALFA'), L('9', '1', 100, 'ALFA')], [X('9', '1', 1, 'ALFA')])[0], [CONFERIR, CONFERIR]);
assert.deepEqual(roda([L('9', '1', 100, 'ALFA')], [X('9', '1', 1, 'ALFA', 'a'), X('9', '1', 1, 'ALFA', 'b')])[0], [CONFERIR]);
// outro fornecedor com mesmo nota + série não vira candidato; mesmo valor com outro nome pede conferência
assert.deepEqual(roda([L('5', '1', 100, 'ALFA')], [X('5', '1', 9, 'BETA')]).slice(0, 2), [[FALTA], 1]);
assert.deepEqual(roda([L('5', '1', 100, 'ALFA')], [X('5', '1', 1, 'BETA')]).slice(0, 2), [[CONFERIR], 0]);
// chave válida vence a heurística; chave inválida volta para ela
const c43 = '2926129999999900019155001000000005100000005', c = c43 + dvChave(c43);
assert.deepEqual(roda([L('1', '9', 100, 'NOME ANTIGO', c)], [X('5', '1', 1, 'BETA', c)])[0], [COM]);
assert.deepEqual(roda([L('5', '1', 100, 'BETA', c)], [X('5', '1', 1, 'BETA', 'outra')]).slice(0, 2), [[FALTA], 1]);
assert.deepEqual(roda([L('5', '1', 100, 'BETA', '123')], [X('5', '1', 1, 'BETA', c)])[0], [COM]);
console.log('ok');
