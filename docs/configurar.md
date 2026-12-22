# Ligar o banco de dados e o login com Google

Leva uns 20 minutos e só precisa ser feito uma vez. Tudo usa planos gratuitos.

## 1. Criar o banco no Supabase

1. Crie uma conta em https://supabase.com e um projeto novo no plano Free. Escolha a região de São Paulo.
2. Abra **SQL Editor**, cole todo o conteúdo de [`supabase/schema.sql`](../supabase/schema.sql) e execute.

## 2. Criar o login no Google

1. No Supabase, abra **Authentication**, depois os provedores de login, e escolha **Google**. Copie o endereço de retorno (Callback URL).
2. Em https://console.cloud.google.com, crie um projeto e abra **Google Auth Platform**.
3. Preencha o nome do site e o seu e-mail. Em **Audience**, escolha usuários externos e publique o app. Sem publicar, só e-mails de teste conseguem entrar.
4. Em **Clients**, crie um cliente do tipo **Web application**:
   - **Authorized JavaScript origins**: `https://felipeyg.github.io`
   - **Authorized redirect URIs**: o endereço copiado do Supabase
5. Copie o Client ID e o Client Secret para a tela do Google no Supabase e ative o provedor.

O Client Secret fica só no Supabase. Nunca coloque no código nem envie em mensagens.

## 3. Dizer ao Supabase onde fica o site

Em **Authentication**, na configuração de URLs, use `https://felipeyg.github.io/buracos-bauru/` como **Site URL** e também na lista de redirecionamentos.

## 4. Ligar o site ao banco

Em `public/config.json`, preencha `supabaseUrl` com o endereço do projeto e `supabaseKey` com a chave **publishable**.
Essas duas informações são públicas por natureza. A chave **secret** (ou `service_role`) nunca deve ir para o código.

## 5. Virar administrador

Entre no site uma vez com a sua conta Google. Depois execute no **SQL Editor**, trocando o e-mail pelo seu:

```sql
insert into public.admins (user_id)
select id from auth.users where email = 'seu-email@exemplo.com';
```

Recarregue o site. O botão **Pedidos** vai aparecer no topo.

## Limites do plano gratuito

- 500 MB de banco e 1 GB de fotos. Cada foto é reduzida antes do envio e tem no máximo 1 MB.
- O Supabase pausa projetos gratuitos depois de 1 semana sem uso. Para voltar, abra o projeto no painel do Supabase e reative.
