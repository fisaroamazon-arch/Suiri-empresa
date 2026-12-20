# Suíri Empresa — Central de comando (4.4.36)
 
## Regras
- Central abaixo do cabeçalho existente: Empresa para quem tem permissão pertinente; Minha jornada disponível a cada usuário. Hoje, semana atual (segunda-feira), mês atual e intervalo escolhido. O comparativo usa o mesmo número de dias imediatamente anteriores.
- Indicadores em tempo real não mudam com o filtro de histórico. As horas consideram somente turnos encerrados, recortados no período e descontadas as pausas. Conclusões atuais e arquivadas são deduplicadas pelo ID da tarefa e instante de conclusão.
- As contas são exibidas apenas como contagem para quem tem a permissão correspondente. A lista de concluídas abre sob demanda, com as 50 mais recentes. Gráficos simples em CSS, sem dependência externa.
- A opção Participa de missões nasce ativa, inclusive para perfis existentes. Alterá-la exige administrador da mesma empresa. Não interfere no papel administrativo nem no livro ponto. Não permite desligar com missão em andamento. O banco rejeita novas designações, início e união quando desativada; conclusão anterior e XP histórico não são apagados. O ranking atual omite o perfil desativado. Uma designação antiga pode ser editada/repassada.
- A interface e as consultas respeitam as permissões existentes; o isolamento definitivo continua garantido pela RLS e pelos gatilhos do banco. Nenhuma consulta usa chave de serviço.

## Liberação
1. Rodar a validação completa do PR no GitHub, incluindo a compilação Android de verificação.
2. Testar a migração num ambiente de ensaio com cópia do esquema atual (sem dados pessoais); conferir RLS, ranking, desativação, reativação e duas empresas distintas.
3. Após aprovação, aplicar a migração versionada antes da publicação web/APK oficial. Manter os backups e a assinatura Android existentes. Usar o empacotador oficial com versão 4.4.36, sem substituir o manifesto de produção manualmente.
4. No aparelho: testar os três temas, conta administrativa, funcionário com e sem participação, troca de contas, livro ponto independente, histórico de semana/mês, permissões financeiras e instalação sobre 4.4.35.

## Tests
- `node validacao/test-execucao-tarefas.mjs`: regressão de execução/checklist e permissões.
- `node validacao/test-participacao-missoes.mjs`: migração repetível e regras no PGlite, esquemas UUID e bigint.
- `node validacao/test-central.mjs`: DOM, escopo e cálculos do período com registros fictícios.
- A produção e os aparelhos reais não foram alterados por estes testes.
