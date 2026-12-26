# Suíri Empresa 4.4.53

Esta candidata deriva da versão 4.4.52 preparada para a loja. O pacote de alterações não inclui chaves de assinatura. O fluxo de compilação usa os segredos já configurados no repositório.

## Implantação coordenada

1. Validar a migração de convivência em homologação e revisar os termos, a política de privacidade, o acesso à fila de denúncias e o procedimento de análise por quem opera o serviço.
2. Validar o aplicativo da loja, a versão web e o APK direto com o mesmo banco de teste. A nova interface exige a função de convivência. Após a migração, clientes antigos sem aceite registrado podem ter o envio de mensagens e avisos recusado. Disponibilizar a atualização para todos os canais antes de liberar o teste com dados reais.
3. Confirmar que existe uma pessoa autorizada para atender denúncias envolvendo o único administrador da empresa. Tais casos permanecem registrados e ocultos do denunciado. O atendimento independente desses casos depende de operação restrita no serviço. Não conceder aos clientes acesso às tabelas privadas.
4. Confirmar o certificado da chave de envio e o código de versão disponível na Play Console. Validar o AAB assinado no aparelho pelo canal interno, incluindo login, troca de perfil, saída, Voltar, modo sem conexão, teclado, privacidade e exclusão de conta. Testar a barra nativa com navegação por gestos e por três botões.
5. Validar e publicar o serviço de envio atualizado junto com a migração de novas tarefas. Essa migração retira do aplicativo a autorização de solicitar testes de 30 segundos. O ciclo normal de cinco minutos permanece. Após atualizar, entrar novamente ou abrir o app conectado para registrar a nova categoria. Conferir a entrega em aparelho real com a tela bloqueada e depois com o app aberto. Verificar avisos gerais, individuais, por setor, desativação da categoria, troca de usuário e ausência de duplicatas.
6. Conferir o acesso online antes do envio. A configuração padrão mantém apenas a demonstração local. O modo online exige provisionamento separado.

## Acesso privado de avaliação

Usar somente um novo projeto de homologação sem dados reais e sem cadastros públicos. Instalar ali o esquema completo da aplicação, com autenticação por senha, permissões, rotinas, Realtime, serviço de push e agendamentos próprios. Configurar a autenticação para que os perfis de revisão não dependam de códigos temporários. Não copiar dados de produção, credenciais da equipe ou registros de ponto.

Em estação privada, fornecer SUIRI_REVISAO_URL e SUIRI_REVISAO_PUBLICAVEL do projeto de revisão e SUIRI_REVISAO_ADMIN apenas ao processo de provisionamento. Executar android/play/revisao/contas.mjs com Node, passando o caminho de um arquivo privado novo fora do repositório. Guardar os dois pares de acesso em cofre privado. Em caso de falha parcial, conferir as contas antes de retomar. Não incluir segredos em commits, logs ou artefatos.

Aplicar android/play/revisao/restaurar.sql somente no ambiente de avaliação após confirmar os dois papéis. A rotina repõe os registros operacionais de exemplo às 03h de Brasília. Identidades, aceites, denúncias e configurações de push ficam preservados. É uma restauração de dados de exemplo e não um apagamento integral. Conferir o agendamento e repetir a entrada após um ciclo. Monitorar alterações de conta que possam bloquear o acesso dos revisores.

Para a compilação, configurar apenas SUIRI_REVISAO_URL e SUIRI_REVISAO_PUBLICAVEL como variáveis do repositório. Testar os dois perfis com o pacote assinado. Registrar as credenciais nos campos privados de acesso ao app na Play Console e conferir se gastos, ponto, relatórios e configurações estão acessíveis ao perfil correto. Não inserir as senhas na descrição pública.

## Texto em inglês para o acesso online após ativação

Select “Acesso do revisor” on the sign-in screen. Enter the supplied email and password, then select “Entrar”. Use the manager credentials to create and assign a task under “Missões”. Use the staff credentials on a second device to receive the task and check “Ponto”. Allow notifications when prompted. The review company has no location restriction by default. Its manager can set a test area using the current location. Task and attendance examples reset daily at 03:00 Brasília time. Select “Sair da avaliação” to sign out. To change roles, reopen the online access screen and use the other credentials.

## Instruções em inglês para a revisão

Open the app and select “Administrador” under “Conheça o Suíri Empresa” on the sign-in screen. When online testing is enabled, choose “Explorar demonstração local” for this local walkthrough. No registration, email code or phone verification is needed to open the demo. The initial profile is a manager. Choose “Equipe” and confirm “Trocar” to switch to a staff profile. Choose “Gestão” to switch back. Both roles share the same fictional data on this device. Select “Sair” to leave the demo.

Use “Missões” for tasks, “Ponto” for attendance and “Avisos” for the notice board. Under “Avisos”, open “Segurança e convivência” for terms, reporting and blocking. Use the staff profile to report a notice from another user. The demo runs locally and does not send real push notifications or connect to a live company. External services require separate review access.

To check text moderation as a manager, open “Avisos”, then “Notificações” and “Publicar aviso”. Accept the terms. Enter “Teste” as the subject and “idiota” in the message field. The app should prevent publication and keep the draft. Change the message to “Bom dia, equipe” and submit again. This check is for the local demo only.

## Testadores sem CNPJ

Na tela de acesso, escolher Administrador ou Funcionário. No modo local, o aplicativo abre a mesma empresa fictícia por instalação. Os dois perfis compartilham os registros locais, inclusive depois de sair. O armazenamento temporário é indicado na tela caso a gravação local não esteja disponível. Limpar os dados do Android apaga o histórico local. Usar somente dados fictícios. O perfil de gestão pode adicionar funcionários de exemplo na aba Equipe. Para testar o GPS, permitir localização precisa somente durante o uso. A demonstração local não envia push nem sincroniza com outro aparelho.

Para a opção online, instalar o projeto isolado e concluir o provisionamento dos revisores antes de ativar os testes anônimos. Atualizar a rotina restaurar.sql desta versão. Instalar testadores.sql exclusivamente nesse projeto. Ela restringe os cadastros convencionais e exige um ambiente dedicado. Habilitar login anônimo apenas nesse projeto, revisar os limites de autenticação por IP e manter as verificações de acesso do banco. Verificar as políticas de armazenamento, os módulos, a entrega de push e o Realtime. Ativar a variável SUIRI_TESTADORES_ONLINE com valor 1 somente após essas verificações. Sem ela, os dois botões usam o banco local.

Cada instalação online utiliza sessões independentes de administrador e funcionário. A empresa do revisor é a única sujeita à restauração diária. O botão Opções permite a troca de perfil. Um administrador pode gerar um código de uso único para outra pessoa usar em Tenho um convite. O código é válido por 15 minutos e pode ser revogado. Convites dão acesso de funcionário. A empresa pessoal do convidado continua separada. Um aparelho mantém uma empresa própria e um vínculo como convidado. Sem recuperação de identidade após apagar os dados do app. Não usar informações pessoais.

Limites iniciais configuráveis em testadores.sql para o piloto fechado de 14 dias. São até 50 empresas, 300 identidades anônimas no total, 8 perfis por empresa, 12 emissões por hora por empresa e 8 tentativas de entrada a cada 15 minutos por usuário. Acompanhar consumo, denúncias e dados inativos. Para um lançamento aberto, dimensionar esses limites e definir expiração e exclusão das contas antes de ampliar o acesso. O histórico local não é enviado ao servidor quando a demonstração online é habilitada.
