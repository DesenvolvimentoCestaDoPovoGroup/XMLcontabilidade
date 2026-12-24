# Conferência de NF-e: plano e features

Fonte das colunas e regras: planilha `autorizacao-fiscal-nfe-xml-difal-antecipacao` (6 abas, 43 colunas em Itens_NFe) e uma NF-e real de 14 itens.

## Entregue na v1

| Feature | Origem na planilha |
|---|---|
| Importar vários XML ou um .zip, com aviso de arquivo inválido, evento e nota repetida | Leia-me, Mapa_XML |
| Um item por linha, com as 32 colunas que vêm do XML | Itens_NFe A:AF |
| Tipo de cálculo, alíquota interna, FCP, redução, MVA e crédito, por item ou em lote (inclusive por NCM) | Itens_NFe AG:AL |
| Base, MVA ajustada, base final, valor a recolher e alerta, calculados na hora | Itens_NFe AM:AQ |
| Conferência automática: qtd × unitário, ICMS, PIS e COFINS, soma dos itens × total, CFOP × UF, dígito da chave, situação da nota | novo |
| Totais por nota | Resumo_NFe |
| Folha de autorização para impressão | Autorizacao_Fiscal |
| Método do DIFAL, FCP no denominador, padrões e responsáveis | Parametros |
| Excel no próprio modelo, com fórmulas ativas; CSV | todas |

## Entregue na v2 (ainda não publicada)

| Feature | Detalhe |
|---|---|
| Relatório de entradas do RMS em PDF, Excel ou CSV | lido no navegador; soma conferida com o total impresso |
| Cruzamento relatório × XMLs, 1 para 1 | chave válida, ou nota + série + valor + fornecedor; estados COM XML, SEM XML, CONFERIR VALOR e XML FORA DO RELATÓRIO |
| Lista de cobrança | CSV das notas sem XML; abas Conferencia_RMS e Sem_XML no Excel, só quando há relatório |
| Autorização em PDF | baixar para ver antes de imprimir |
| Memória de cálculo por item, agrupamento por nota ou NCM, desfazer | painel lateral e barra de seleção |

As notas e o relatório ficam só na memória da página. Bibliotecas em `app/vendor/`: fflate, pdf.js e SheetJS, carregadas do próprio site; as duas últimas só ao abrir um relatório.

## Defeitos do modelo original, corrigidos no arquivo exportado

1. AQ3:AQ502 com um parêntese a menos: o Excel não abre o arquivo.
2. Data de criação inválida em docProps/core.xml: mesmo efeito.
3. Resumo_NFe: SUMIF/COUNTIF comparam só 15 dígitos da chave e somam juntas notas do mesmo fornecedor no mês.
4. MVA acima de 100% era dividida por 100 de novo (140% virava 1,4%).
5. DIFAL sem alíquota interna mostrava #VALOR! na base.

## Fora do escopo

NFS-e, login, banco de dados, histórico compartilhado, integração com outros sistemas.

## Depende da contabilidade

- Alíquota interna, FCP, MVA e enquadramento por produto/UF: não vêm do XML.
- Um XML interestadual real, para validar DIFAL e antecipação com um valor já apurado.
- Tabela por NCM, se quiserem preenchimento automático.

## Rodar e testar

- `node server.mjs` e abrir http://localhost:5180. Para publicar, basta a pasta `app/`.
- `node test/gerar.mjs saida.xlsx saida.json 60` e depois `test/conferir-excel.ps1 -D pasta -Nomes saida` (requer Excel).
- `node test/rms.mjs` testa a leitura e o cruzamento do relatório com dados fictícios.
