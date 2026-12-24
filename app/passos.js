// Regras de preenchimento por tipo e memória de cálculo com os números do item.
import { DIFAL, PARCIAL, TOTAL, SEM } from './calc.js';

const USA = {
  [DIFAL]: ['pICMS', 'interna', 'fcp'], [PARCIAL]: ['interna', 'reducao', 'credito'],
  [TOTAL]: ['pICMS', 'interna', 'mva', 'credito'], [SEM]: [],
};
const OBRIGATORIO = { [DIFAL]: ['pICMS', 'interna'], [PARCIAL]: ['interna'], [TOTAL]: ['pICMS', 'interna', 'mva'], [SEM]: [] };
/** Sem tipo definido, qualquer campo pode ser preenchido antes. */
export const usa = (tipo, campo) => !tipo || USA[tipo].includes(campo);
export const falta = (it, campo) => !!it.tipo && OBRIGATORIO[it.tipo].includes(campo) && it[campo] == null;

export function situacao(it) {
  if (!it.tipo) return ['Definir tipo', 'neutro'];
  if (it.tipo === SEM) return ['Sem cálculo', 'neutro'];
  const nomes = { interna: 'alíquota interna', pICMS: 'pICMS', mva: 'MVA' };
  const f = Object.keys(nomes).filter(c => falta(it, c)).map(c => nomes[c]);
  if (f.length) return [`Falta ${f.join(' e ')}`, 'aviso'];
  return it.calc.valor == null ? ['Conferir dados', 'aviso'] : ['Calculado', 'ok'];
}

const n = v => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const p = v => `${v.toLocaleString('pt-BR', { maximumFractionDigits: 4 })}%`;

/** Lista de [rótulo, conta, resultado]. */
export function passos(it, par) {
  const c = it.calc, partes = [`vProd ${n(it.vProd)}`];
  for (const [campo, sinal] of [['vDesc', '−'], ['vFrete', '+'], ['vSeg', '+'], ['vOutro', '+'], ['vIPI', '+']])
    if (it[campo]) partes.push(`${sinal} ${campo} ${n(it[campo])}`);
  const r = [['Base da operação', partes.join(' '), n(c.base)]];
  if (c.valor == null) return r;
  const fcp = it.fcp ?? 0, icms = it.vICMS ?? 0, credito = c.credito ?? 0;
  let bruto;
  if (it.tipo === DIFAL && par.metodo === 'Base única') {
    bruto = c.base * (it.interna - it.pICMS + fcp) / 100;
    r.push(['DIFAL, base única', `${n(c.base)} × (${p(it.interna)} − ${p(it.pICMS)}${fcp ? ` + FCP ${p(fcp)}` : ''})`, n(c.valor)]);
  } else if (it.tipo === DIFAL) {
    const noDen = fcp && par.fcpNoDenominador === 'Sim';
    bruto = c.baseFinal * (it.interna + fcp) / 100 - icms;
    r.push(['Base no destino', `(${n(c.base)} − ICMS origem ${n(icms)}) ÷ (1 − ${p(it.interna)}${noDen ? ` − FCP ${p(fcp)}` : ''})`, n(c.baseFinal)],
      ['DIFAL, base dupla', `${n(c.baseFinal)} × ${fcp ? `(${p(it.interna)} + FCP ${p(fcp)})` : p(it.interna)} − ${n(icms)}`, n(c.valor)]);
  } else {
    bruto = c.baseFinal * it.interna / 100 - credito;
    if (it.tipo === TOTAL) r.push(['MVA ajustada', `(1 + ${p(it.mva)}) × (1 − ${p(it.pICMS)}) ÷ (1 − ${p(it.interna)}) − 1`, `${n(c.mvaAjustada * 100)}%`],
      ['Base ST', `${n(c.base)} × (1 + ${n(c.mvaAjustada * 100)}%)`, n(c.baseFinal)]);
    else if (it.reducao) r.push(['Base reduzida', `${n(c.base)} × (1 − ${p(it.reducao)})`, n(c.baseFinal)]);
    r.push([it.tipo === TOTAL ? 'Antecipação total' : 'Antecipação parcial', `${n(c.baseFinal)} × ${p(it.interna)} − crédito ${n(credito)}`, n(c.valor)]);
  }
  if (bruto < -0.005) r.push(['Resultado negativo', `A conta dá ${n(bruto)}; a planilha considera zero`, n(0)]);
  return r;
}
