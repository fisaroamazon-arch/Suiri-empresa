# Suíri Empresa 4.4.41 — confiabilidade offline

Próxima etapa autônoma após a 4.4.40: proteger e tornar visível a fila local, especialmente em aparelhos de uso compartilhado e conexões instáveis. Nenhuma alteração de esquema, política RLS, valores ou registros existentes.

## Alterações
- Indicador informa sem conexão, aguardando envio, envio em curso, conexão instável, bloqueio e armazenamento ilegível. Não informa sucesso quando há pendências.
- Toque em Ver fila: modal com total, agrupamento pelo tipo de ação, orientação e última tentativa nesta sessão. Sem valores, nomes de clientes, conteúdo de avisos ou mensagens privadas do servidor. Botão de retry só quando há conexão; fechar não altera a fila.
- Mantém ordem e preserva a ação com erro e as seguintes; não descarta ações desconhecidas ou armazenamento ilegível. Retentativa ao reconectar, retornar à tela quando a falha é de conexão, ou manualmente. A validação de duplicata só ocorre na mesma conta e empresa. Respostas de sessão anterior não exibem toast nem atualizam a outra conta. A fila continua particionada por usuário e empresa; operações confirmadas são removidas de modo incremental após reler a fila.
- Atualizar dados aguarda o processamento e não anuncia sincronização integral se o dispositivo/servidor não confirmou tudo. Não executa uma nova sincronização de outra conta depois de troca durante a atualização.

## Validação
- `test-fila-confiavel.mjs`: envio rejeitado, nova tentativa, falha de rede com indicador online, armazenamento ilegível preservado, troca de sessão durante confirmação de duplicata, nova ação simultânea, tipos desconhecidos e agrupamento sem dados privados.
- `test-fila-sessao.mjs`: regressão de isolamento de conta/empresa.
- Suite DOM com banco fictício: integração de entrada e saída de ponto offline e consumo, aprovações, tarefas, relatórios e demais regressões. Não usa dados reais.

## Limites
- A fila permanece local; não é backup, e pode ser perdida se o sistema operacional apagar o armazenamento do app. Não limpa nem tenta reparar JSON ilegível automaticamente. Não há edição, exclusão ou reordenação de ações pendentes nesta tela.
- O bloqueio de envio é por instância do aplicativo; não é uma garantia de fila exclusiva entre abas ou dispositivos. Mantém as proteções de idempotência e RLS existentes. Erros que exigem correção no servidor ainda dependem de revisão humana.
- Sem alteração no Supabase ou na assinatura. Validar a revisão e a construção Android em CI antes de incorporar à produção. A verificação visual no aparelho permanece pendente.
