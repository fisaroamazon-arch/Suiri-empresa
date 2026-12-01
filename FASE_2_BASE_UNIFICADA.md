# Suíri Empresa · fase 2

Site e APK usam os mesmos arquivos web. O Android carrega a interface em um WebView e detecta o adaptador nativo em tempo de execução. O navegador registra o service worker da versão. A tela de configurações mostra o identificador do pacote.

A branch integra a fonte da versão Android 4.4.2 e preserva o download anteriormente publicado no repositório. O pacote de distribuição só é criado quando o APK e a pasta web passam pela verificação de todos os recursos e do manifesto. O APK de homologação tem identificador próprio e pode coexistir com o APK 4.4.2 no celular.

## Validação local ou no GitHub Actions

O workflow **Verificar base web e Android** executa os testes com dados fictícios, compila um APK e verifica a igualdade byte a byte com a pasta usada pelo navegador. Esse build de verificação vem sem backend para impedir operações contra o Supabase publicado. A assinatura gerada pelo workflow serve exclusivamente à verificação.

Em um ambiente com Python 3, JDK 21, Platform 35 e Build Tools 35.0.0, a mesma verificação pode ser reproduzida assim.

```bash
npm ci --prefix validacao --ignore-scripts
npm test --prefix validacao
export SUIRI_TEST_KEYSTORE="$PWD/../suiri-verificacao.jks"
python3 android/preparar-assets.py . ../suiri-web-verificacao \
  --ambiente verificacao --revisao "$(git rev-parse --short=12 HEAD)"
bash android/build-test.sh ../suiri-web-verificacao ../Suiri-Verificacao.apk
python3 android/package-web.py ../suiri-web-verificacao \
  ../Suiri-Verificacao.apk ../Suiri-Verificacao.zip
```

## Homologação pelo celular

Com um projeto Supabase de testes configurado, informe a URL e a chave **publicável** em `SUIRI_HOMOLOGACAO_URL` e `SUIRI_HOMOLOGACAO_CHAVE_PUBLICAVEL` no ambiente de build. Informe também o endereço HTTPS da prévia web em `SUIRI_HOMOLOGACAO_SITE_URL` para os e-mails do Android. Use a mesma sequência com `--ambiente homologacao` e uma pasta de saída vazia. O gerador recusa a URL do Supabase e o domínio web de produção nesse modo. A mesma pasta web vai para o ambiente web de testes e para o APK. No Poco F7, compare a versão em **Perfil → Configurações** e valide login, quiosque, ponto, tarefas, consumo, câmera, notificações e recuperação de senha com contas fictícias.

O build de verificação usa um identificador Android de homologação. Para testes de atualização, mantenha a mesma chave de homologação entre builds. Uma atualização do APK de produção exige a chave de assinatura daquele aplicativo.

## Supabase e corte futuro

O SQL `banco/08_PROTECAO_RPC_LEGADAS.sql` prepara a retirada do acesso direto a duas funções administrativas antigas. A migração é idempotente e seus testes verificam concessões efetivas sem chamar rotinas destrutivas. O contrato atual de exclusão permanece disponível.

A próxima rodada deve conferir o baseline de produção e validar em um projeto separado as migrações 03–07 e a 08. O APK publicado e o banco atual têm níveis de esquema diferentes. O ponto por GPS, o ranking, as categorias e o cron precisam do esquema correspondente. O teste real de recuperação de senha no WebView depende também do fluxo de redirecionamento configurado para o ambiente.

A publicação posterior deve usar o pacote gerado e verificado, com o APK produzido a partir da mesma pasta. Antes dela, ficam pendentes o ensaio de restauração e o fluxo multiempresa com convites, associações, papéis e a matriz de permissões da fase 2.

## Nova assinatura Android

A prévia `4.4.3-previa` usa o identificador `br.com.suiri.empresaprevia` e pode ser instalada ao lado da 4.4.2. Ela usa a configuração do Supabase atual. Use a conta habitual e sincronize lançamentos pendentes no aplicativo antigo antes de removê-lo. A sessão e a fila local pertencem à instalação que as criou.

O GitHub Actions entrega o APK de prévia no artefato **Suiri_Empresa_4.4.3_Previa**. A chave de prévia é temporária e descartada no runner. Para reinstalar outra prévia com o mesmo identificador e outra assinatura, remova apenas a prévia anterior.

O primeiro APK com a nova assinatura definitiva usa o canal `oficial`, com o identificador `br.com.suiri.empresa`. Para assinar esse canal, gere um PKCS#12 sob controle do mantenedor e guarde uma cópia em local seguro. O build exige o arquivo e a senha em `SUIRI_TEST_KEYSTORE` e `SUIRI_KEYSTORE_PASSWORD`. Defina `SUIRI_SIGNING_ALIAS` se o alias não for `suiri-teste`. Nas próximas atualizações, informe o APK oficial anterior em `SUIRI_PREVIOUS_APK` para conferir o pacote, a assinatura e o código da versão. A assinatura definitiva e o deploy seguem separados do CI de prévia.

## Ranking por empresa

O controle **Ranking mensal** fica em **Perfil → Configurações** para administradores. A configuração usa a empresa da sessão. Quando o ranking está oculto, a consulta não retorna nomes ou pontos. As execuções de tarefas continuam produzindo pontuação e a reativação restaura o acesso ao mês corrente.

Instale as migrações 09 e 10, nessa ordem, após a 06. O workflow **Verificar ranking no Supabase** usa um Supabase descartável no GitHub Actions, com contas e empresas fictícias. Ele testa o login e as chamadas à Data API sem depender de um projeto publicado.

## Vínculo e permissões por empresa

A migração 11 cria os vínculos a partir dos perfis existentes e registra novos cadastros na mesma transação do perfil. A empresa indicada no perfil é validada contra o vínculo ativo da conta. As permissões continuam sendo administradas no perfil da equipe, e o servidor aplica essas permissões somente na empresa do vínculo. O login, as políticas de acesso, o ranking, os módulos e a revisão de consumo usam essa validação.

O fluxo atual usa uma empresa por sessão. Convites, escolha entre empresas e administração de vínculos pertencem a uma entrega posterior. Instale a 11 após as migrações 01, 02, 09 e 10. O Supabase descartável valida contas antigas e novas, inativação e isolamento pela Data API.

## Dependências do ranking

A migração 12 registra que o ranking depende das tarefas. **Tarefas** é a base operacional deste piloto. O administrador controla a visibilidade do ranking em **Perfil → Configurações**, onde também vê essa dependência. O servidor valida os pré-requisitos ao ativar módulos e os módulos dependentes ao desativá-los. A configuração é conferida na empresa do vínculo ativo.

A versão 1 da consulta de módulos continua retornando os módulos configuráveis. A versão 2 acrescenta a lista de pré-requisitos. Instale a 12 após a 11 antes de publicar os novos Ajustes.

## Modelos por segmento e setores editáveis

A migração 13 instala dez modelos que combinam setores iniciais e uma ordem de atalhos. O cadastro sugere um modelo pelo CNAE principal retornado pela consulta ao CNPJ. A pessoa pode confirmar a sugestão, escolher outro modelo ou deixar a seleção para depois. A escolha do cadastro se aplica quando o CNPJ cria uma empresa nova.

Administradores podem aplicar um modelo, criar um setor ou renomeá-lo em **Perfil → Configurações → Modelo e setores da empresa**. A aplicação adiciona os setores que faltam e reorganiza os atalhos que a sessão pode abrir. Os códigos dos setores são preservados no perfil, nas tarefas e nos avisos. O catálogo público contém os modelos iniciais. As escolhas e os setores de cada empresa dependem do vínculo ativo.

A mesma interface é usada na web e no APK. Os códigos de atividade selecionados foram conferidos na classificação do IBGE. [API de CNAE do IBGE](https://servicodados.ibge.gov.br/api/v2/cnae/subclasses)
