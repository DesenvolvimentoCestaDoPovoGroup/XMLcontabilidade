// Réplica das fórmulas AL:AQ da aba Itens_NFe. Percentuais entram como 19 = 19%.
export const DIFAL = 'DIFAL', PARCIAL = 'ANTECIPAÇÃO PARCIAL', TOTAL = 'ANTECIPAÇÃO TOTAL', SEM = 'SEM CÁLCULO';
export const TIPOS = [DIFAL, PARCIAL, TOTAL, SEM];

const pct = v => (v == null ? null : v / 100);

export function calcular(it, par) {
  const interna = pct(it.interna), inter = pct(it.pICMS), mva = pct(it.mva);
  const fcp = pct(it.fcp) ?? 0, reducao = pct(it.reducao) ?? 0;
  const origem = it.vICMS ?? 0;
  const credito = it.credito ?? it.vICMS;
  const base = Math.max(0, it.vProd - it.vDesc + it.vFrete + it.vSeg + it.vOutro + it.vIPI);
  const mvaAjustada = mva == null || inter == null || interna == null || interna >= 1
    ? null : Math.max(0, (1 + mva) * (1 - inter) / (1 - interna) - 1);

  let baseFinal = null, valor = null;
  if (it.tipo === DIFAL) {
    if (par.metodo === 'Base única') {
      baseFinal = base;
      if (inter != null && interna != null) valor = Math.max(0, base * (interna - inter) + base * fcp);
    } else {
      const den = interna == null ? 0 : 1 - interna - (par.fcpNoDenominador === 'Sim' ? fcp : 0);
      if (den > 0) baseFinal = (base - origem) / den;
      if (inter != null && baseFinal != null) valor = Math.max(0, baseFinal * (interna + fcp) - origem);
    }
  } else if (it.tipo === PARCIAL || it.tipo === TOTAL) {
    if (it.tipo === PARCIAL) baseFinal = base * (1 - reducao);
    else if (mvaAjustada != null) baseFinal = base * (1 + mvaAjustada);
    if (interna != null && baseFinal != null) valor = Math.max(0, baseFinal * interna - (credito ?? 0));
  }
  return { base, credito, mvaAjustada, baseFinal, valor, memoria: memoria(it, par, valor) };
}

function memoria(it, par, valor) {
  if (!it.tipo) return '';
  if (it.tipo === SEM) return 'Sem cálculo — conferir enquadramento.';
  if (it.interna == null) return '⚠ Informe a alíquota interna do destino.';
  if (it.tipo === DIFAL && it.pICMS == null) return '⚠ Informe pICMS interestadual do XML.';
  if (it.tipo === TOTAL && it.mva == null) return '⚠ Informe a MVA original (ou pauta) do produto/UF.';
  if (valor == null) return '⚠ Confira os dados do item.';
  if (it.tipo === DIFAL) return `DIFAL ${par.metodo}: base final × (interna+FCP) − ICMS origem (base única: base × diferença + FCP).`;
  if (it.tipo === PARCIAL) return 'Parcial: base × (1−redução) × alíquota interna − crédito ICMS.';
  return 'Total: base × (1+MVA ajustada) × alíquota interna − crédito ICMS.';
}

export function resumir(itens) {
  const r = { itens: itens.length, base: 0, total: 0, pendentes: 0, semTipo: 0, qtd: {}, valor: {} };
  for (const t of TIPOS) r.qtd[t] = r.valor[t] = 0;
  for (const it of itens) {
    r.base += it.calc.base;
    if (!it.tipo) { r.semTipo++; continue; }
    r.qtd[it.tipo]++;
    r.valor[it.tipo] += it.calc.valor ?? 0;
    r.total += it.calc.valor ?? 0;
    if (it.calc.memoria.startsWith('⚠')) r.pendentes++;
  }
  return r;
}
