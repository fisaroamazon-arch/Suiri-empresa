# 4.4.47 — Missões coletivas, rotinas e continuação offline (PR de revisão)

Depende da 4.4.46 (SQL 39 → 40 → 41 → 42). Executar SQL 43 somente no banco de homologação, depois dos anteriores. Não aplicar produção, não publicar APK nesta revisão.

## Trabalho no APK
- Uma missão disponível sem destinatário pode ser iniciada por um responsável ou ter apoio registrado por colegas do mesmo escopo (não há troca de dados local entre celulares desconectados). O ajudante confirma o apoio somente após o responsável efetivamente concluir a missão. O pedido de conclusão com checklist local incompleto não conclui oficialmente a missão: precisa das evidências de todos os itens obrigatórios.
- A cópia da definição é confirmada pelo servidor via RPC v2. Cópias antigas, ou quando o servidor só tem v1, não habilitam os novos controles. Rotinas representam a ocorrência salva; não se gera uma nova ocorrência sem consulta ao servidor.
- Missão iniciada online: responsável e ajudantes que já estavam na execução intacta podem continuar a registrar subtarefas e conclusão/apoio offline. Mantém o identificador da execução existente.
- A fila protegida anterior permanece. Após reinício do aparelho, avisa que o relógio não pode ser confirmado; marcas realizadas depois do reinício continuam evidências provisórias e não recebem aprovação automática por este fluxo. Não apaga ações existentes.

## Conferência
Na Central de Comando → registros offline → conciliação diária → equipe → analisar jornada → “Analisar equipe, rotina ou continuação”. Apenas administrador total, com conferência independente, justificativa e prévia validada novamente dentro da transação. Compara a ordem declarada (não a ordem de chegada), a referência da missão, o dia/ciclo, a autoria dos itens e a jornada oficial encerrada de cada participante. As evidências recusadas permanecem no histórico; não entram na proposta. Um início independente concorrente, ausência de confirmação, edição de tarefa, duplicação de item, lacuna na fila, relógio suspeito, jornada inconsistente ou folha fechada bloqueia o lançamento. Conflitos recebidos após o lançamento são visíveis, não revertem o resultado automaticamente.

Só o responsável pode concluir oficialmente; o checklist integral continua obrigatório, exceto quando configurado de outra forma no próprio servidor. O lançamento usa o contexto interno do SQL 41 e os mesmos gatilhos de histórico e XP, com um intervalo real por integrante. A confirmação do apoio não estende a pontuação depois da conclusão. Uma rotina pode gerar novo recibo somente em data distinta e após reinício oficial; recibos repetidos não lançam XP novamente.

## Limites conscientes
- Fluxo novo aceita execução sem pausas e em um único dia, com jornada oficial fechada e todos os integrantes elegíveis. A conciliação individual V1 continua disponível para missões não recorrentes com pausas.
- Apoio que termina antes do responsável, pausas coletivas, início online já pausado/reiniciado, recém-chegado a uma execução online, tarefas autônomas, múltiplas cópias conflitantes, virada de data e jornadas/folhas especiais ficam em revisão. Não fabricar horas nem substituir dados oficiais.
- GPS e horários declarados não são atestação. Verificar outros aparelhos disponíveis antes do lançamento. O modo de contingência não é substituto de uma rede local ou replicação em tempo real.
- Testes automatizados usam dados fictícios no PGlite (UUID/bigint) e JSDOM; não certificam o Android físico nem o ambiente Supabase real.

## Homologação necessária
1. Instalar em Androids de teste, autenticar e preparar cópia de cada conta.
2. Desligar internet, registrar jornada e grupo (um responsável, um apoio), checklist dividido e confirmação após o fim. Enviar em ordem invertida ao voltar a rede; conferir histórico, autoria, ponto e XP.
3. Repetir envio e simular início concorrente, mudança de checklist e confirmação ausente. Verificar bloqueios; repetir uma rotina após mudança oficial de ocorrência. Testar início online seguido de trabalho offline.
4. Reiniciar aparelho com fila pendente, conferir persistência e aviso, trocar conta, retomar internet; validar segurança e conciliação de evidências.
5. Confirmar SQL e versão do APK em homologação, evolução de migração e backup antes de decidir produção.
