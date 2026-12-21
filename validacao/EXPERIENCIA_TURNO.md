# Suíri Empresa | Revisão da experiência de uso

Base 4.4.47 · 21 de dezembro de 2026 · Prévia para site e Android

## O que mudou para quem está no turno

A tela Missão concentra o ponto e a lista de trabalho. Avisos e Solicitações abrem a seção correspondente da Central com um toque. No caminho anterior eram três toques pelo menu lateral. A contagem considera a tela Missão aberta e o menu fechado. O botão de retorno informa o destino. O menu lateral continua disponível por botão e gesto.

| Área | O que dificultava o uso | Mudança na prévia |
| --- | --- | --- |
| Acesso | Marca repetida e textos clicáveis sem comportamento de botão | Título conforme entrada ou cadastro, ações por teclado e botão para conferir a senha. A senha volta a ficar oculta ao enviar. |
| Ponto | A tela continuava verificando o turno mesmo depois de liberar a entrada | Estado explícito, entrada em destaque e pausa separada do encerramento. As confirmações permanecem. |
| Missões | Criação distante da lista e necessidade de abrir grupos para encontrar itens | Criação junto ao título, busca por título e subtarefa sem acentos, filtro de urgentes e limpeza que restaura as categorias. A ordem manual é preservada. |
| Central | Três setas parecidas atualizavam conjuntos de dados diferentes | A seta superior atualiza a seção em uso. Na visão geral ela inclui as recomendações. |
| Ao vivo | Mensagem ultrapassava o cartão em 390 px | Texto e ação passam para outra linha quando falta espaço. O teste incluiu um nome comprido. |
| Gestão | O retorno e o cadeado apareciam dentro de Compras. A atualização geral omitia o comercial. | Retorno comum, seções de tamanho regular, atualização de vendas e busca direta por caixa, contas e compras. |
| Equipe | O rótulo de um seletor antigo aparecia mesmo oculto. A edição dos cargos vinha antes da escolha de pessoa. | Ficha e seleção primeiro, edição dos nomes dos cargos abaixo. |
| Minha empresa | Exclusão misturada aos ajustes de uso diário | Exclusão por último, separada e fora dos resultados de busca. |
| Perfil e relatórios | Repetição de controles no topo e uma passagem pela operação antes do relatório individual | Cabeçalho compacto com empresa e usuário. A ficha abre o relatório diretamente. |
| Menu e ajustes | Cadeados em telas distintas para escolher onde começar | Busca de funções por nome e sinônimos. O seletor Tela inicial usa as páginas disponíveis e preserva a preferência da conta no aparelho para administradores, sócios e gerentes. |

As cenas Ametista, Atlântico e Âmbar continuam na entrada e em Missão. Nas páginas internas a área de trabalho começa mais acima. Em telas a partir de 800 px, a lista do turno fica ao lado da identificação e do ponto. O texto das prioridades continua visível sem depender apenas da cor. A interface usa as fontes já incluídas no projeto.

## O que foi corrigido no código

- Um só controlador decide qual das nove telas exibir. As rotas passam pelas permissões existentes. Foram retirados o menu oculto anterior e os blocos que repetiam a alternância de tela.
- A abertura de categorias, leitura de avisos, exclusão de colaborador e edição do catálogo tinham implementações substituídas durante o carregamento. Foram mantidas as versões efetivamente usadas. A inicialização ainda tem etapas complementares de sessão, empresa e quiosque.
- Foram retiradas seis definições antigas relativas à fila e à execução offline. A implementação vigente continua separando a fila por usuário e empresa. Não há alteração de registros, migrações ou limpeza da fila.
- A busca do menu usa as seções autorizadas da empresa e revalida o destino ao tocar. A busca de tarefas usa somente os cartões preparados para a pessoa. Os termos de pesquisa ficam na página e não são enviados ao servidor.
- A atualização geral impede dois toques simultâneos, evita solicitar duas vezes o painel ao vivo pelo mesmo caminho e consulta módulos administrativos conforme a permissão. Não há mudanças nos cálculos de XP, pagamento, descontos ou jornada.

## Evidência e limites

Foram executadas as 55 invocações da suíte de validação com dados fictícios. Após os ajustes finais de apresentação e busca, a suíte de interface foi repetida sem erros não tratados. Os testes incluem consulta sem acentos, subtarefa, filtro de prioridade, atualização da lista com filtro ativo, retorno a Missão e abertura de Contas a pagar.

No Chromium foram percorridas as nove telas principais e as seções de avisos, solicitações, contas, compras e caixa nas larguras 320, 360, 390, 430, 768, 820 e 1240 px. Foi conferido o limite horizontal de botões, campos, seletores e títulos expansíveis visíveis. Uma conta sem poderes administrativos foi usada para conferir a busca restrita. Isso não certifica todas as combinações de texto ampliado, formulários preenchidos, leitores de tela ou aparelhos.

O APK de verificação foi compilado com o SDK 35 e assinatura de teste. Os 69 arquivos do manifesto conferem byte a byte com a pasta web gerada. Essa compilação é isolada do servidor real. O APK distribuído e os arquivos de versão da publicação anterior não foram substituídos. Para a próxima versão, gerar novamente os recursos com o empacotador do projeto e conferir o pacote oficial assinado antes da distribuição.

## Próximas melhorias por prioridade

1. **Validar no turno real com dados de teste.** No Poco F7 e em um aparelho de entrada, medir o tempo para registrar ponto, localizar uma urgência, pedir reposição e conferir uma compra. Verificar teclado, botão Voltar, modo quiosque, retorno da rede, GPS e notificações com o app fechado. Comparar com a versão anterior, anotando toques errados e pedidos de ajuda.
2. **Acompanhar pedidos de ponta a ponta.** Em Minhas solicitações, mostrar quando um pedido foi recebido, quem assumiu e se a reposição foi atendida. Antes de desenvolver, conferir quais etapas têm registro confiável no banco e definir quem pode mudar cada estado. Evitar inferir entrega a partir do pagamento.
3. **Tratar pendências em conjunto.** Avaliar uma lista para supervisão com atrasos, aprovações e conflitos offline. Cada linha deve abrir a solicitação original e permitir voltar ao mesmo filtro. Não misturar valores financeiros com itens visíveis ao restante da equipe.
4. **Simplificar formulários extensos.** Em criação de tarefa, testar título, destino e prioridade à vista e agrupar recorrência, horários e subtarefas em seções expansíveis. Mostrar resumo de tudo que estiver ativo antes de salvar. Em relatórios, medir o uso de períodos e filtros antes de oferecer presets.
5. **Continuar a limpeza visual.** Migrar estilos inline de formulários antigos para componentes compartilhados, testar contraste com texto ampliado e conferir telas de resultado com listas longas. Conservar as cores funcionais de urgência, andamento e conclusão.

## Referências de projeto

- [Android Developers — adaptação da navegação e tamanho de alvos](https://developer.android.com/develop/adaptive-apps/quality-guidelines/adaptive-app-quality/tier-2)
- [W3C — WCAG 2.2, foco, contraste e alvos de interação](https://www.w3.org/TR/WCAG22/)
- [Microsoft Dynamics 365 — acesso a etapas auxiliares no aplicativo de logística](https://learn.microsoft.com/pt-br/dynamics365/supply-chain/supply-chain-management-mobile-app/detours)
- [SAP Fiori — listas de trabalho](https://www.sap.com/design-system/fiori-design-web/v1-108/discover/frameworks/sap-fiori-elements/list-report/worklist-sap-fiori-elements)
- [Nielsen Norman Group — limitações visuais de protótipos gerados por IA](https://www.nngroup.com/articles/ai-prototyping/)
