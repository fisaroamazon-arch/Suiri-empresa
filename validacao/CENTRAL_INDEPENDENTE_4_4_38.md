# Central de Comando independente — proposta 4.4.38

## Organização
- Página própria no menu lateral, imediatamente após Missão, sempre acessível a perfis ativos, inclusive quando a empresa usa ordem de atalhos personalizada. Não altera o catálogo de navegação armazenado no banco.
- Visão geral: Suíri Inteligente primeiro, escopo Empresa/Minha jornada, indicadores atuais e gráficos por período. Consultas de indicadores somente enquanto a visão geral está visível; consulta inteligente em segundo plano preservada, servidor e regras intactos.
- Avisos e aprovações: mural, notificações, revisão de tarefas/diárias pelo mural e atalho de aprovação de consumo (mesma operação existente; contador e permissões sincronizados). As notificações continuam acessíveis pelo sino.
- Solicitações: consumo pessoal, pedido de reposição e atalho de lançar vale para quem possui permissão financeira. A lista de reposições da equipe é restrita à permissão de compras e à empresa da sessão.
- Missão: ponto, pausas, tarefas e subtarefas, delegação, histórico de realizações.
- Ao vivo, Relatórios, Equipe, Gestão, Perfil e Minha empresa continuam páginas completas. A Central abre as rotas existentes quando é necessária uma ação; não replica suas funcionalidades.
- Respeita os três temas existentes, navegação acessível e preferência por movimento reduzido.

## Validação
- Testes da Central: seleção de seção, calendário, escopo por empresa/usuário, ausência de consultas de gráficos fora da página, link de indicadores para Missão e limpeza de sessão.
- Regressão completa de DOM: navegação padrão/personalizada, ícones, funcionários e gestão, mural/notificações, reposição, consumo, autorizações, ponto, execução de missões e isolamento.
- Não exige migração Supabase nem alteração no serviço de push. CI de Web/Android e verificação em aparelho antes de publicar a próxima versão oficial.
