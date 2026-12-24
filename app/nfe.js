// Leitura do XML da NF-e/NFC-e e conferências aritméticas.
const filho = (no, ...nomes) => {
  for (const nome of nomes) {
    no = no && [...no.children].find(c => c.localName === nome);
    if (!no) return null;
  }
  return no;
};
const texto = (no, ...nomes) => filho(no, ...nomes)?.textContent.trim() ?? '';
const numero = (no, ...nomes) => {
  const t = texto(no, ...nomes);
  if (t === '') return null;
  const n = Number(t);
  if (!Number.isFinite(n)) throw new Error(`valor inválido em ${nomes.at(-1)}: "${t}"`);
  return n;
};
const primeiro = (doc, nome) => doc.getElementsByTagNameNS('*', nome)[0] ?? null;

export const formatarDoc = d =>
  d.length === 14 ? d.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5')
  : d.length === 11 ? d.replace(/^(.{3})(.{3})(.{3})(.{2})$/, '$1.$2.$3-$4') : d;

export function decodificar(bytes) {
  const cab = new TextDecoder('latin1').decode(bytes.subarray(0, 200));
  const enc = cab.match(/encoding=["']([^"']+)["']/i)?.[1] ?? 'utf-8';
  try { return new TextDecoder(enc).decode(bytes); } catch { return new TextDecoder().decode(bytes); }
}

// Módulo 11; código ASCII − 48 cobre também o CNPJ alfanumérico.
export function dvChave(chave) {
  let soma = 0, peso = 2;
  for (let i = 42; i >= 0; i--) { soma += (chave.charCodeAt(i) - 48) * peso; peso = peso === 9 ? 2 : peso + 1; }
  const r = soma % 11;
  return r < 2 ? 0 : 11 - r;
}

export function lerNota(xml, arquivo) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('XML corrompido ou incompleto');
  const inf = primeiro(doc, 'infNFe');
  if (!inf) {
    const evento = primeiro(doc, 'infEvento');
    if (evento) throw new Error(`é um evento da nota (${texto(evento, 'detEvento', 'descEvento') || texto(evento, 'tpEvento')}), não a nota`);
    throw new Error('não é uma NF-e (sem a tag infNFe)');
  }
  const ide = filho(inf, 'ide'), emit = filho(inf, 'emit'), dest = filho(inf, 'dest');
  const prot = primeiro(doc, 'infProt');
  const idChave = (inf.getAttribute('Id') ?? '').replace(/^NFe/, '');
  const tot = filho(inf, 'total', 'ICMSTot');
  const nota = {
    arquivo, chave: texto(prot, 'chNFe') || idChave, idChave,
    nNF: texto(ide, 'nNF'), serie: texto(ide, 'serie'),
    emissao: (texto(ide, 'dhEmi') || texto(ide, 'dEmi')).slice(0, 10),
    emitente: texto(emit, 'xNome'), fantasia: texto(emit, 'xFant'), docEmit: texto(emit, 'CNPJ') || texto(emit, 'CPF'), ufOrigem: texto(emit, 'enderEmit', 'UF'),
    destinatario: texto(dest, 'xNome'), docDest: texto(dest, 'CNPJ') || texto(dest, 'CPF'), ufDestino: texto(dest, 'enderDest', 'UF'),
    ambiente: texto(ide, 'tpAmb'), cStat: texto(prot, 'cStat'), motivo: texto(prot, 'xMotivo'),
    vNF: numero(tot, 'vNF'), totais: {},
  };
  if (!nota.chave) throw new Error('nota sem chave de acesso');
  for (const t of ['vProd', 'vDesc', 'vFrete', 'vSeg', 'vOutro', 'vIPI', 'vBC', 'vICMS', 'vBCST', 'vST', 'vPIS', 'vCOFINS',
    'vII', 'vIPIDevol', 'vFCPST', 'vICMSDeson', 'vICMSMonoReten']) nota.totais[t] = numero(tot, t);

  nota.itens = [...inf.children].filter(c => c.localName === 'det').map(det => {
    const prod = filho(det, 'prod'), imp = filho(det, 'imposto');
    const icms = filho(imp, 'ICMS')?.children[0] ?? null;
    const pis = filho(imp, 'PIS')?.children[0] ?? null, cofins = filho(imp, 'COFINS')?.children[0] ?? null;
    return {
      nota, nItem: Number(det.getAttribute('nItem')),
      codigo: texto(prod, 'cProd'), descricao: texto(prod, 'xProd'), ncm: texto(prod, 'NCM'), cest: texto(prod, 'CEST'),
      cfop: texto(prod, 'CFOP'), cst: texto(icms, 'CST') || texto(icms, 'CSOSN'), unidade: texto(prod, 'uCom'),
      qtd: numero(prod, 'qCom'), vUnit: numero(prod, 'vUnCom'), vProd: numero(prod, 'vProd') ?? 0,
      vDesc: numero(prod, 'vDesc') ?? 0, vFrete: numero(prod, 'vFrete') ?? 0, vSeg: numero(prod, 'vSeg') ?? 0,
      vOutro: numero(prod, 'vOutro') ?? 0, vIPI: numero(imp, 'IPI', 'IPITrib', 'vIPI') ?? 0,
      vBC: numero(icms, 'vBC'), pICMS: numero(icms, 'pICMS'), vICMS: numero(icms, 'vICMS'),
      vBCST: numero(icms, 'vBCST'), pICMSST: numero(icms, 'pICMSST'), vICMSST: numero(icms, 'vICMSST'),
      noTotal: texto(prod, 'indTot') !== '0',
      pis: { vBC: numero(pis, 'vBC'), p: numero(pis, 'pPIS'), v: numero(pis, 'vPIS') },
      cofins: { vBC: numero(cofins, 'vBC'), p: numero(cofins, 'pCOFINS'), v: numero(cofins, 'vCOFINS') },
      pICMSdoXml: numero(icms, 'pICMS') != null,
      tipo: '', interna: null, fcp: null, reducao: null, mva: null, credito: null,
    };
  });
  if (!nota.itens.length) throw new Error('nota sem itens');
  for (const it of nota.itens) it.achados = conferirItem(it);
  nota.achados = conferirNota(nota);
  return nota;
}

const f2 = n => n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const difere = (a, b) => Math.abs(a - b) > 0.0151; // um centavo de arredondamento é normal

function conferirItem(it) {
  const a = [], erro = m => a.push({ erro: true, m }), aviso = m => a.push({ erro: false, m });
  if (it.qtd != null && it.vUnit != null && difere(it.qtd * it.vUnit, it.vProd))
    erro(`Qtd × unitário dá ${f2(it.qtd * it.vUnit)}, vProd é ${f2(it.vProd)}`);
  const produto = (nome, t) => {
    if (t.vBC != null && t.p != null && t.v != null && difere(t.vBC * t.p / 100, t.v))
      erro(`${nome}: base × alíquota dá ${f2(t.vBC * t.p / 100)}, XML traz ${f2(t.v)}`);
  };
  if (it.cst !== '51') produto('ICMS', { vBC: it.vBC, p: it.pICMS, v: it.vICMS }); // 51 = diferimento
  produto('PIS', it.pis); produto('COFINS', it.cofins);
  const { ufOrigem: o, ufDestino: d } = it.nota;
  if (o && d && d !== 'EX') {
    if (it.cfop[0] === '5' && o !== d) aviso(`CFOP ${it.cfop} é interno, mas a nota vai de ${o} para ${d}`);
    if (it.cfop[0] === '6' && o === d) aviso(`CFOP ${it.cfop} é interestadual, mas origem e destino são ${o}`);
  }
  return a;
}

function conferirNota(n) {
  const a = [], erro = m => a.push({ erro: true, m }), aviso = m => a.push({ erro: false, m });
  if (n.chave.length !== 44) erro('Chave de acesso não tem 44 posições');
  else if (dvChave(n.chave) !== Number(n.chave[43])) erro(`Dígito verificador da chave não confere (esperado ${dvChave(n.chave)})`);
  if (n.idChave && n.idChave !== n.chave) erro('Chave do protocolo é diferente da chave da nota');
  if (!n.cStat) aviso('XML sem protocolo de autorização');
  else if (!['100', '150'].includes(n.cStat)) erro(`Situação ${n.cStat}: ${n.motivo}`);
  if (n.ambiente === '2') aviso('Nota de homologação, sem valor fiscal');
  const t = n.totais;
  const soma = (rotulo, total, valor) => {
    const s = n.itens.reduce((x, it) => x + (valor(it) ?? 0), 0);
    if (total != null && difere(s, total)) erro(`${rotulo}: itens somam ${f2(s)}, total da nota é ${f2(total)}`);
  };
  soma('vProd', t.vProd, it => (it.noTotal ? it.vProd : 0));
  for (const c of ['vDesc', 'vFrete', 'vSeg', 'vOutro', 'vIPI', 'vBC', 'vICMS', 'vBCST']) soma(c, t[c], it => it[c]);
  soma('vICMSST', t.vST, it => it.vICMSST);
  soma('vPIS', t.vPIS, it => it.pis.v); soma('vCOFINS', t.vCOFINS, it => it.cofins.v);
  const z = k => t[k] ?? 0;
  const nf = z('vProd') - z('vDesc') + z('vST') + z('vFCPST') + z('vICMSMonoReten') + z('vFrete') + z('vSeg') + z('vOutro') + z('vII') + z('vIPI') + z('vIPIDevol');
  // ICMS desonerado pode ou não ser deduzido, conforme a UF.
  if (n.vNF != null && difere(nf, n.vNF) && difere(nf - z('vICMSDeson'), n.vNF))
    aviso(`Total da nota é ${f2(n.vNF)}; a soma dos componentes dá ${f2(nf)}`);
  return a;
}
