# Amostras privadas (não versionadas)

Coloque aqui textos **reais** copiados do app do banco. Tudo nesta pasta é
ignorado pelo git (veja `.gitignore`), só este README sobe.

## Como nomear

| Arquivo | Uso |
|---|---|
| `<qualquer-nome>-AAAA-MM.txt` ou `-mmm-AAAA.txt` | o mês/ano no nome é o **vencimento** da fatura (usado para inferir o ano das compras); ex.: `fatura-jan-2027.txt` |
| `<qualquer-nome>.txt` | extrato ou fatura; o tipo é detectado automaticamente, como na página |
| `<nome>.esperado.tsv` (opcional) | saída esperada para o `.txt` de mesmo nome: vira teste de regressão |

Sem mês/ano no nome, a fatura usa o mês atual como vencimento.

## Rodar

```sh
npm test                                  # fixtures públicas + amostras privadas
node scripts/conversor-extrato.mjs <arquivo.txt>       # ver a saída de um arquivo
node scripts/conversor-extrato.mjs <arquivo.txt> --salvar-esperado  # congela a saída atual como .esperado.tsv
```

Amostras sem `.esperado.tsv` são checadas só por sanidade: nenhuma linha
ignorada, datas válidas, valores no formato `1.234,56` e, se o extrato
tiver linhas de saldo, lançamentos batendo com os saldos do banco.
