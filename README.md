# Buracos de Bauru

Mapa colaborativo dos buracos nas ruas de Bauru, para computador e celular.

- Qualquer pessoa vê o mapa, há quanto tempo cada buraco está aberto e o painel da cidade.
- Quem entra com Google cadastra buracos (gravidade obrigatória, foto opcional, data antiga permitida) e avisa consertos.
- O administrador aceita ou recusa os avisos. Com 3 ou mais pessoas, o pedido aparece como confiável, mas nunca é aceito sozinho.

## Rodar no computador

```sh
npm install
npm run dev
npm test
```

Enquanto `public/config.json` estiver sem os dados do Supabase, o site abre em modo de demonstração, com buracos inventados.
Para ligar o banco de dados e o login, siga [docs/configurar.md](docs/configurar.md).

## Serviços usados

| Para quê | Serviço | Onde fica no código |
|---|---|---|
| Mapa | OpenFreeMap, com dados do OpenStreetMap | `src/map.ts` |
| Rua e bairro | Nominatim, desligável com `addressLookup: false` | `src/address.ts`, `public/config.json` |
| Banco, login e fotos | Supabase | `src/supabase-store.ts`, `supabase/schema.sql` |
| Hospedagem | GitHub Pages | `.github/workflows/publicar.yml` |
