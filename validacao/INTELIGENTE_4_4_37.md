# Suíri Inteligente — 4.4.37 (proposta de desenvolvimento)

## Acordos Grill-me
- Motor próprio, sem API de IA externa. Regras explicáveis e aprendizado estatístico por empresa; recomendações nunca executam alterações de negócio.
- Central de Comando: Empresa e Minha jornada; visibilidade por escopo e permissões reais. Funcionário vê apenas recomendações destinadas ao seu perfil.
- Crítico, Atenção e Melhoria. Após uma gravação sincronizada, marca a empresa para a próxima rodada do cron (até um minuto em condições normais; não é entrega garantida). Revisão periódica a cada 15 minutos; aprendizado diário. Push crítico genérico e sem dados pessoais no payload, condicionado a preferências e vínculo ativo.
- Revisar abre a tela existente, adiar suspende por duas horas, dispensar oculta para aquele usuário até reativação ou nova ocorrência. O registro permanece ativo enquanto a evidência existe. Nenhum botão aprova pagamentos, consumos, tarefas ou registros de ponto automaticamente. Histórico de decisões preservado.
- Cache em memória por conta, empresa, permissões e visão. Offline mostra a última consulta **da sessão ativa** e bloqueia decisões; após fechar totalmente o app, não há cache persistente de recomendações nesta entrega, para evitar exposição de dados em aparelhos compartilhados.
- Não se infere fraude, culpa, ausência ou produtividade individual com base no tempo bruto. Pausas são respeitadas; tempo excessivo é uma oportunidade de revisar a operação.

## Regras iniciais por área
| Área | Evidência e recomendação |
|---|---|
| Missões e subtarefas | Prazo configurado expirado em execução sem pausa, missão urgente pendente, checklist obrigatório restante; missão urgente designada pessoal. Prazo manual ancorado no início, com virada de dia. |
| Livro ponto | Turno aberto há mais de 18h, orienta conferência, sem declarar falta. |
| Desempenho | Mediana de duração por missão em 90 dias, mínimo de 5 amostras válidas; execução ativa acima de 150%, com explicação e sem comparar funcionários. |
| Aprovações | Missões e diárias aguardando aprovação conforme as permissões separadas. |
| Compras/consumo | Pedidos pendentes e solicitações de consumo aguardando revisão, incluindo a visão pessoal de consumo; sem quantias no assistente. |
| Contas | Contas pendentes vencendo ou vencidas; direciona para o financeiro, sem executar pagamento. |
| Sistema | Ausência de sinal recente do worker de push havendo aparelhos registrados; estado desatualizado do próprio motor e indicação de offline. Não comprova perda de mensagens. |

Oportunidades identificadas hoje/na semana são resumidas na página detalhada. O modelo adaptativo desta versão aprende duração de missões, não todos os indicadores. O módulo pode ser desativado por administrador na interface; não altera o livro ponto, ranking, histórico ou regras de aprovação. A exclusão do perfil/empresa também remove os dados correspondentes do módulo.

## Segurança e liberação
Tabelas internas com RLS, sem acesso direto de anon/authenticated; RPCs de consulta/decisão validam vínculo atual, escopo e permissões. O cron processa até 30 empresas por rodada e tenta novamente após falha, com bloqueio por empresa. O envio crítico usa o canal de push e deduplicação do servidor existentes; a categoria nova exige a versão atualizada da Edge Function.

Antes de liberar:
1. Verificação completa web/Android no PR (inclui testes novos), e revisar o esquema em ambiente de ensaio.
2. Testar em aparelho real: três temas, Moto G05, conta gestora/funcionário, offline e troca de conta, notificações com aplicativo fechado, revogação de permissões.
3. Após autorização, publicar a Edge Function `suiri-enviar-push` atualizada e a migração, confirmar o cron e o RPC, gerar o APK com assinatura oficial e verificar site/APK juntos. Não publicar web/APK sem a migração.
4. Conferir no banco após implantação o agendador, RLS, alertas e histórico sem alterar registros reais.

Testes locais: `node validacao/test-inteligente.mjs` (PGlite UUID e bigint), `node validacao/test-inteligente-dom.mjs` (JSDOM), regressão da Central, participação e execução de missões. O banco de produção permanece intacto durante esta etapa.
