# ai-frontend-lab

Repositório de experimentos frontend. Cada pasta na raiz com `index.html`,
`README.md` ou `package.json` é um projeto publicado no GitHub Pages.

## Publicação
- `scripts/publish-projects.mjs` copia cada projeto (ou o build, se houver `npm run build`) para `docs/<projeto>/`; o workflow roda só no push para `main`.
- `docs/` também é versionado: ao mudar um projeto estático, **copie os arquivos para `docs/<projeto>/`** no mesmo commit (`diff -r <projeto> docs/<projeto>` deve sair vazio).
- Não coloque testes/ferramentas dentro da pasta do projeto (seriam publicados): use `tests/<projeto>/` e `scripts/`.

## Conversor de extrato (`conversor-extrato/`)
HTML estático sem build. Toda a lógica fica em `parser.js` (sem DOM; `window.ConversorExtrato` no browser, `module.exports` no Node). `index.html` é só UI e chama `converter(texto, {modo, ref, cabecalho})`.

Regras de domínio que não são óbvias:
- Saída: linhas para colar nas abas mensais da planilha de orçamento do usuário (`LAYOUTS` em `parser.js`). Fatura → bloco **Cartão de crédito** (colunas F:L: Categoria, Data, Estabelecimento, Descrição / detalhe, Valor, Conta, Parcela). Extrato → bloco **Dinheiro/Pix** (M:R: as mesmas, sem Parcela). Cola-se a partir da coluna Categoria.
- Categoria: sugestão por `REGRAS_CATEGORIA` (só regras genéricas de alta precisão, validadas contra o histórico do usuário; sem correspondência fica vazia). Descrição / detalhe sai sempre vazia (o usuário escreve). Conta: fatura = `Cartão de crédito`, extrato = escolhida na tela (padrão `Itaú`). Os nomes precisam existir nas listas da planilha (ver `CATEGORIAS`/`CONTAS` em `tests/conversor-extrato/amostras.mjs`).
- Parcela sai como `7 de 10` (nunca `7/10`, que a planilha converte em data). No bloco Pix, sem coluna Parcela, ela vai na descrição.
- `FORA_DA_PLANILHA`: salário, fatura paga e rendimento (extrato) e pagamento da fatura (na fatura) não saem nas linhas; aparecem num aviso. Incluí-los quebraria a célula de Conferência da planilha, que exige que todo valor do bloco caia em despesa, investimento, estorno, crédito ou cashback.
- Nunca coloque nomes de pessoas ou estabelecimentos tirados dos dados do usuário em regras ou fixtures: o repositório é público.
- Sinal: compras/saídas positivas, entradas/créditos negativos. O extrato inverte o sinal do banco; a fatura não.
- Fatura só tem dia/mês. O ano vem do **mês de vencimento** (`ref`): a compra mais recente que não passe de `ref + 1 mês`. Em parcelas, a fatura mostra a data da compra original, então o limite recua `parcela atual - 1` meses (`inferirAno`).
- Extrato: `NOME 11/12` no fim da descrição costuma ser data (PIX), não parcela. É tratado como data se o mês for o da transação ou o anterior.
- Extrato com colunas `valor` e `saldo`: o primeiro valor é o lançamento; linhas `SALDO ...` são descartadas.
- Formatos reais de extrato do Itaú vistos: CSV exportado (`data;desc;valor`, CRLF, sem separador de milhar, acentos em UTF-8 duplo como `TomÃ¡s`) e cópia do app (um campo por linha, linhas `SALDO TOTAL DISPONÍVEL DIA`, separador `dezembro 2026`). Os dois geram a mesma saída; valores saem sempre como `1.234,56`.
- As linhas de saldo do extrato servem de conciliação: `converter` devolve `divergenciasSaldo` (vazia = os lançamentos batem com os saldos do banco).

## Testes e ferramentas
- `npm test`: `node --test tests/` (sem dependências).
- `tests/conversor-extrato/fixtures/`: amostras **sintéticas** versionadas; `X.txt` + `X.esperado.tsv`. O modo é detectado automaticamente (como na página); do nome só vem o vencimento, `AAAA-MM` ou `mmm-AAAA` (ex.: `fatura-jan-2027.txt`).
- `tests/conversor-extrato/amostras-privadas/`: amostras **reais** do usuário, gitignored (só README/.gitignore sobem). Nunca copie esse conteúdo para fixtures, commits, mensagens ou serviços externos; anonimize antes.
- `node scripts/conversor-extrato.mjs <arquivo|-> [--ref AAAA-MM] [--modo m] [--json] [--salvar-esperado]`: roda o parser e lista problemas de sanidade (linhas ignoradas, datas inválidas, `R$` na descrição). Use para depurar uma amostra antes de mexer no parser; `--salvar-esperado` congela a saída como regressão (revise antes).

## Verificação no navegador (playwright-cli)
```sh
(cd conversor-extrato && python3 -m http.server 8765 &)
playwright-cli -s=conv open http://localhost:8765/
playwright-cli -s=conv snapshot          # refs: textarea, select modo, mês/ano, botão Gerar
playwright-cli -s=conv fill <ref> "$(cat tests/conversor-extrato/fixtures/<arquivo>.txt)"
playwright-cli -s=conv click <ref-gerar>
playwright-cli -s=conv eval "document.getElementById('output').value" --format=string
playwright-cli -s=conv close
```
As refs mudam depois de `goto`/`reload` (prefixo `f1e…`): tire um novo snapshot. O único erro esperado no console é o 404 do favicon.
