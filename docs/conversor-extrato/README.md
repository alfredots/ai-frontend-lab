# Conversor de extrato / fatura

Ferramenta estática (HTML + JS) que converte texto copiado de extrato bancário ou fatura de cartão em um arquivo `.txt` padronizado com colunas: data, estabelecimento, tipo de transação e valor.

## Estrutura

- `index.html`: interface.
- `parser.js`: toda a lógica de conversão (testável em Node).
- Testes: `tests/conversor-extrato/` (`npm test` na raiz).

A saída é feita para colar na planilha de orçamento, na aba do mês:

- **Fatura** → bloco *Cartão de crédito*, a partir da coluna F: Categoria, Data, Estabelecimento, Descrição / detalhe (vazia), Valor, Conta (`Cartão de crédito`), Parcela (`7 de 10`).
- **Extrato** → bloco *Dinheiro/Pix*, a partir da coluna M: as mesmas colunas, sem Parcela, com a conta escolhida na tela.

A categoria é uma sugestão (vazia quando não há regra). Salário, pagamento de fatura e rendimentos não entram nas linhas: aparecem num aviso à parte. Na fatura, informe o mês/ano de **vencimento**: o ano de cada compra, inclusive o de parcelas antigas, é calculado a partir dele.

## Uso local

Abra `index.html` no navegador ou sirva a pasta com qualquer servidor estático.

## GitHub Pages

Após push na branch `main`, o projeto é publicado automaticamente em:

`https://<seu-user>.github.io/ai-frontend-lab/conversor-extrato/`
