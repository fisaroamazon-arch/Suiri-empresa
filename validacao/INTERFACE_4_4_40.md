# Suíri Empresa 4.4.40 — clareza, períodos e ficha individual

Plano aprovado no Grill-me: interface híbrida; períodos inteligentes; filtros universais; ficha da equipe; comparações; agrupamento dos históricos e exportação.

## Implementação

- Componente `app-visao.js` compartilha cálculos de datas, filtros avançados com rascunho/cancelamento, opções em botões ou checkboxes, busca e paginação de listas, resumo de filtros e agrupamento de registros. Permissões e identidade são reconferidas antes de aplicar; troca de página fecha a janela.
- Períodos relativos persistem como preferência local, identificada pelo usuário e empresa; datas personalizadas são validadas. Central começa no dia, relatórios e vendas no mês, desempenho e extrato pessoal no mês. O Ao vivo conserva a configuração anterior de horário por conta. Preferências não são sincronizadas com outros dispositivos nesta versão.
- Relatórios permitem seleção simultânea de colaboradores, setores e categorias onde o recorte se aplica. Acerto individual somente com uma pessoa. Consultas utilizam os recortes nos dados e as políticas existentes do banco; PDF/Excel continuam baseados nos registros completos, não no HTML visível.
- Resultados apresentam indicadores e gráficos primeiro; tabelas agrupadas por dia, semana ou mês, com detalhes recolhidos e paginação em lotes de 25 linhas. Exportação analítica não depende da expansão. Históricos sem coluna de data permanecem em grupo próprio. Central também recolhe e pagina missões concluídas, sem truncar as primeiras 50.
- Ficha individual da equipe reúne cadastro, cargos/setor, Livro ponto, missões, financeiro e gerenciamento de acesso. O seletor antigo é um valor interno sincronizado, não um controle adicional. Operações existentes mantêm seus IDs e autorizações, com isolamento ao trocar a seleção. Exclusão e recuperação de acesso permanecem administrativas; não inicia qualquer exclusão automaticamente.
- Comparação de períodos equivalentes, diferenças absolutas e relativas quando o denominador existe; variação de missões na Central é observação agregada, sem avaliação automática individual. Jornada é calculada com pausas descontadas. Dispensados de ponto não aparecem como em expediente. Registros históricos reais permanecem completos; o banco atual não registra toda a vigência temporal das dispensas, portanto não há reclassificação retroativa dos indicadores históricos.
- Gestão comercial: período mensal por padrão, todos os períodos acessíveis com um toque. Os cartões de saldo e atraso indicam explicitamente totais, independentemente da data da venda. Filtros de cliente, compras, contas e histórico ao vivo usam o componente comum.
- Nenhuma alteração no Supabase, nas fórmulas financeiras, XP, chaves de assinatura ou regras de autenticação. Não consulta dados reais nos testes.

## Critérios de validação
- `test-visao.mjs`: data, preferências isoladas, escolha múltipla, cancelamento, troca de empresa, revogação de acesso, variação sem denominador, agrupamento e paginação.
- `test-dom.mjs`: ficha e seleção sincronizada, gerenciamento de acesso, regressão de cargos/permissões, relatórios com múltiplos setores, detalhes preguiçosos, exportação analítica, operações existentes.
- Suite oficial CI, empacotamento Android e revisão física do Android antes de considerar a publicação concluída.

## Limites deliberados
- A apresentação de detalhes é preguiçosa; as consultas que calculam os totais ainda recuperam os registros necessários para resultados e exportações corretos. Não se promete uma nova API paginada no Supabase.
- Preferências específicas do aparelho são memorizadas por usuário/empresa. Sincronização entre aparelhos e classificação de dispensas históricas exigiriam uma evolução separada.
- Comparações não implicam causa, produtividade individual ou penalidade. O assistente existente continua responsável por alertas de negócio.
