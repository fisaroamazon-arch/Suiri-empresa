# Notificações push do Suíri Empresa

A edição Android com Firebase usa as preferências por categoria da central de avisos. A instalação vincula o token à conta e à empresa ativas. Ao trocar de usuário no quiosque, o aplicativo renova o identificador da sessão e descarta entregas vinculadas à conta anterior. O Android permite testar câmera, localização e o som do aviso sem fazer login no APK de verificação.

O envio em segundo plano cobre avisos do mural, mensagens diretas, vencimentos, atrasos, pagamentos, início e conclusão de tarefas, entrada e saída, consumo, revisão de consumo, reposição e aprovações. As notificações em segundo plano usam um resumo com o tipo do evento. O conteúdo é lido na central depois de abrir o app e restaurar a sessão.

## Ativação no ambiente de testes

1. No Firebase Console, registre um app Android com o pacote do APK a ser compilado. O pacote oficial é `br.com.suiri.empresa`. Use `br.com.suiri.empresahomologacao` para um app de homologação separado e um Supabase de testes.
2. Configure as variáveis de compilação `SUIRI_FIREBASE_APP_ID`, `SUIRI_FIREBASE_API_KEY`, `SUIRI_FIREBASE_PROJECT_ID` e `SUIRI_FIREBASE_SENDER_ID` com os campos correspondentes da configuração **pública** do app Android. A chave de conta de serviço fica exclusivamente no servidor.
3. Aplique `banco/21_NOTIFICACOES_PUSH.sql` no Supabase de testes. Configure os segredos da Edge Function `SUIRI_FIREBASE_SERVICE_ACCOUNT`, com acesso ao envio FCM HTTP v1 do projeto, e `SUIRI_PUSH_WORKER_SECRET`, com um segredo aleatório distinto das chaves do Supabase. Publique `suiri-enviar-push` com o controle de autenticação definido em `supabase/config.toml`.
4. No Vault, configure `suiri_push_url` com a URL da função publicada e `suiri_push_worker` com o mesmo segredo da função. Com Cron, Vault e pg_net habilitados, execute `supabase/programar-push.sql`. A fila é consultada a cada minuto. Lembretes de contas rodam às 8h de Brasília.
5. Compile com `SUIRI_ANDROID_PUSH=1`, Gradle 8.10.2 e o fluxo de assinatura já existente. Valide no Android os 13 tipos, as preferências por conta, a troca no quiosque e a entrega em segundo plano. A versão de verificação sem Firebase configurado serve para conferir a compilação e os avisos locais.

Acompanhe a saúde da Edge Function antes de habilitar em produção. Os dados operacionais e o conteúdo das mensagens continuam protegidos no Supabase.
