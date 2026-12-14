# Conversor de extrato / fatura

Ferramenta estática (HTML + JS) que converte texto copiado de extrato bancário ou fatura de cartão em um arquivo `.txt` padronizado com colunas: data, estabelecimento, tipo de transação e valor.

## Estrutura

- `index.html`: interface.
- `parser.js`: toda a lógica de conversão (testável em Node).
- Testes: `tests/conversor-extrato/` (`npm test` na raiz).

Compras parceladas aparecem como `estabelecimento (7/10)` com tipo `Parcelado`. Na fatura, informe o mês/ano de **vencimento**: o ano de cada compra, inclusive o de parcelas antigas, é calculado a partir dele.

## Uso local

Abra `index.html` no navegador ou sirva a pasta com qualquer servidor estático.

## GitHub Pages

Após push na branch `main`, o projeto é publicado automaticamente em:

`https://<seu-user>.github.io/ai-frontend-lab/conversor-extrato/`
