# Cotador de Componentes JS

Aplicacao JavaScript local para carregar uma planilha Excel com componentes eletronicos e preencher dados de preco, estoque e links usando APIs de fornecedores como Digi-Key, Mouser e Octopart/Nexar.

## Como rodar

```powershell
npm.cmd install
Copy-Item .env.example .env
npm.cmd run dev
```

Depois abra:

```text
http://127.0.0.1:3000
```

## Credenciais

Edite `.env` com as chaves dos fornecedores que voce tiver.

- Mouser: `MOUSER_API_KEY`
- Octopart/Nexar: `NEXAR_CLIENT_ID` e `NEXAR_CLIENT_SECRET`
  - Opcional para teste rapido: `NEXAR_ACCESS_TOKEN`, mas ele expira; para uso normal prefira `Client ID` e `Secret`.
- Digi-Key: `DIGIKEY_CLIENT_ID` e `DIGIKEY_CLIENT_SECRET`
- TME: `TME_APPLICATION_SECRET`, `TME_TOKEN`, `TME_CUSTOMER_NUMBER`
  - O app usa tambem `TME_COUNTRY`, `TME_LANGUAGE` e `TME_CURRENCY`; por padrao ficam `DE`, `EN` e `EUR`.

Se uma credencial estiver ausente, o aplicativo continua funcionando e marca o fornecedor como `missing_credentials` na planilha final.

## Estrategia de cotacao

No template `.xlsm`, o app usa a quantidade total da coluna `J` para escolher a faixa de preco correta de cada fornecedor selecionado. Depois compara as opcoes na moeda definida por `QUOTE_CURRENCY` e preenche o menor preco encontrado em `L`, o fornecedor em `R` e o codigo de compra em `S`.

Para economizar limites de API, cada part number repetido e consultado apenas uma vez por fornecedor durante a geracao. Se quiser impor um teto local por execucao, use:

```text
SUPPLIER_LIMIT_MOUSER=
SUPPLIER_LIMIT_OCTOPART=
SUPPLIER_LIMIT_DIGIKEY=
SUPPLIER_LIMIT_TME=
```

Exemplo: `SUPPLIER_LIMIT_DIGIKEY=100` faz a Digi-Key parar depois de 100 consultas reais nessa geracao.

## Formato da planilha

O app usa a primeira aba do arquivo `.xlsx`. Na tela de preview, escolha a coluna que contem o codigo do componente, por exemplo `MPN`, `Part Number`, `Manufacturer Part Number` ou `Codigo`.

O arquivo baixado mantem os dados originais e adiciona colunas como `mouser_status`, `mouser_unit_price`, `mouser_availability`, `digikey_status`, `octopart_status` e `tme_status`.
