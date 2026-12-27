# Suíri Empresa • Desenvolvimento internacional

Base de teste 4.4.53. A validação gera e inspeciona um bundle temporário, sem assinatura oficial, upload à loja ou distribuição. Nenhum segredo OAuth ou chave de serviço deve ser incluído no aplicativo.

## Recursos e implantação

- A preferência de idioma aparece no login e em Ajustes → Conta e aplicativo. Há sete variantes. A tradução cobre o acesso, o cadastro novo e partes do quiosque, do menu e do ponto. Textos ainda sem tradução permanecem em português. Dados inseridos pela equipe são preservados.
- O login Google usa googleWebClientId independentemente de cadastroGlobal e quiosqueServidor. Esses dois serviços continuam desligados na compilação comum. Em homologação, preparar os assets com um Supabase separado e as variáveis SUIRI_CADASTRO_GLOBAL=1, SUIRI_QUIOSQUE_SERVIDOR=1 e SUIRI_GOOGLE_WEB_CLIENT_ID. Na web, as chaves correspondentes em suiri-config.js são cadastroGlobal, quiosqueServidor e googleWebClientId.
- Em uma cópia da base V4, revisar e testar primeiro as duas migrações de 26/12 do diretório supabase/migrations. A primeira exige convite para CNPJ existente, inclusive nos clientes antigos. Empresas brasileiras já vinculadas mantêm seu UUID e CNPJ. A alteração precisa de lançamento coordenado e testes com cadastros antigos antes da produção.
- O código SUI seguido do identificador da empresa serve para confirmação e referência. Ele não permite entrar. O cadastro por convite usa o link existente. Empresas sem CNPJ não têm integração com o Suíri Família nesta etapa. Os registros informados pelo titular são declaratórios. Consultar um cadastro público não comprova representação.
- Configurar o provedor Google no Supabase e o retorno OAuth no Google Cloud, com cliente Web e cliente Android do pacote br.com.suiri.empresa para cada certificado de distribuição. Manter a verificação de nonce ativa. Confirmar o endereço siteAuth e as URLs permitidas antes de testar. O login web redireciona ao site configurado.
- Publicar suiri-quiosque apenas no projeto de teste com validação de sessão. Confirmar que o aplicativo só recebe a sessão após a senha correta. O limite inicial é de seis tentativas por destino e trinta por origem em cinco minutos, incluindo acertos. Quem usa só Google deve definir a senha do Suíri no próprio perfil para usar o quiosque. Não digitar a senha do Google.
- Não promover para produção sem validar as moedas, fusos, horários de fechamento, relatórios, notificações e a legislação de cada mercado. Revisar políticas de privacidade, tradução das telas restantes e fluxos de exclusão com dados fictícios.

## Testes locais

Na raiz, instalar as dependências de validacao pelo arquivo de lock. Executar node validacao/test-internacional.mjs e, com Playwright para Python e Chromium, python3 validacao/internacional.py. A variável CHROME_BIN é opcional. Os testes usam dados fictícios. As funções auxiliares do banco são simuladas por padrão. SUIRI_TEST_DDL permite fornecer as definições compatíveis para ensaio local. Não usar dados pessoais nos testes.

## Moeda e comunicação

O catálogo android/play/textos-internacionais.json contém os textos propostos para a loja e o site. Nenhum texto é enviado automaticamente ao Play Console. A primeira versão do formulário inclui 16 países e 13 moedas, com país selecionado manualmente e fuso ajustável. Brasil e França têm busca por CNPJ ou SIREN. Os demais registros são declarados. Ao alterar o idioma, a apresentação muda e os lançamentos mantêm valor e moeda. Nesta etapa, o fuso foi ligado à apresentação de horários de relatórios. A apuração de dias, o ponto e o agendamento de notificações ainda precisam de revisão antes da expansão.

## Segunda rodada de homologação

A validação da branch aplica as migrações a uma cópia temporária do Café Lagoa, em memória. O script validacao/test-homologacao-global.mjs recebe o caminho da pasta da demonstração gerada pelo preparo Android. Ele usa as funções de vínculo, convite, autorização, troca no quiosque e exclusão do banco de teste. Apenas as credenciais e a emissão de sessões são simuladas. O arquivo da demonstração permanece intacto.

O calendário da empresa é usado para o dia de registro de ponto, os períodos dos relatórios, as consultas no painel ao vivo, os avisos locais e os filtros de vencimento. As janelas incluem a primeira e a última ocorrência de horários repetidos e respeitam saltos de horário de verão. A data de calendário não desloca um lançamento ao mudar o idioma. O agendamento de push no servidor e rotinas offline ainda exigem testes de ponta a ponta.

O login Google depende de um cliente Web e das credenciais Android para os certificados realmente usados na instalação. Conferir a assinatura do aplicativo na Play Console separadamente do certificado de upload. O segredo do cliente Web pertence apenas à configuração protegida do provedor no Supabase. Para convites, conservar a confirmação adicional por e-mail quando solicitada.

## Validação do login Google

- O site usa o endereço HTTPS de siteAuth como retorno do Supabase. Autorizar exatamente esse endereço em Authentication → URL Configuration. Usar a mesma origem ao iniciar e concluir o fluxo. O Google Cloud recebe o endereço de callback do provedor Google mostrado no painel do Supabase.
- No mesmo projeto Google do cliente web, cadastrar um cliente Android para o pacote br.com.suiri.empresa por SHA-1 de assinatura. Para o APK direto, conferir com apksigner. Para o app instalado pela loja, copiar o SHA-1 de assinatura do app na Play Console. O Android solicita o token com o ID Web. Incluir os IDs em Authentication → Google, com o Web primeiro. Manter a validação do nonce. Nunca incluir o segredo no repositório.
- Instalar Playwright e definir CHROME_BIN com o caminho do Chrome. Na raiz, executar python3 validacao/login-google.py e python3 validacao/internacional.py. Os testes interceptam o tráfego, usam o SDK local e simulam o Google, a ponte Android e o serviço de autenticação.
- Antes de distribuir, testar o retorno no site e em cada instalação assinada. Usar uma conta com o mesmo e-mail já confirmado e conferir o mesmo perfil, empresa e permissões. Repetir com uma conta sem vínculo e com um convite, cancelar a escolha de conta e testar a saída e o login por senha. Validar o retorno de recuperação de senha em separado.
