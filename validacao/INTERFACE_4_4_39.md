# Suíri Empresa 4.4.39 — revisão de controles e navegação

Abrangência: 28 seletores estáticos e 23 ocorrências dinâmicas de controles de seleção/expansão na auditoria do código, incluindo Missões, Central de comando, Gestão, Equipe, Perfil, Relatórios, Minha empresa, Ajustes e modais de cadastro.

- Componente único `app-seletores.js`: painel inferior no celular, janela central no desktop, com cores dos três temas. Seleção única por botão; múltipla por caixas de seleção e confirmação. Busca em listas longas e de pessoas/clientes. Identifica cargo/setor dos funcionários em linha secundária. Sem dependências externas.
- O select original permanece no formulário, visualmente oculto, para manter IDs, validação, opções, dados e eventos. A interface cancela seleção se contexto/registro mudar. Navegação por teclado e cancelamento preservados. Se o navegador não suportar dialog, os selects permanecem nativos.
- Seções details/summary permanecem semanticamente expansíveis; tratamento visual de botão com + e −. Cartões ricos do histórico mantêm conteúdo, com indicador de expansão; grupos já controlados por navegação permanecem ocultos conforme regras existentes.
- Controle de menu ancorado conforme pedido anterior, com faixa contextual ao rolar. Vendas e recebimentos: KPIs compactos, espaço de filtros organizado e ação principal acessível.
- Não altera permissões, cálculo de valores, XP, autenticação, banco ou integração. Central de comando continua página independente.
- Validação: `node validacao/test-seletores.mjs` verifica seleção única/múltipla, busca, formulários, opções ocultas/desativadas, eventos, expansão, modais sobrepostos, alterações dinâmicas, sessão e reset; `test-dom.mjs` inclui o filtro real de vendas e a expansão. Pipeline oficial testa o aplicativo completo e gera APK com assinatura existente.
- Recomendações seguintes: consolidar filtros de listas em um padrão de resumo e redefinição; auditar densidade de relatórios em telas de 320–430 px; reduzir caixas decorativas sem eliminar informações; revisar hierarquia visual e acessibilidade com testes no Android físico.
