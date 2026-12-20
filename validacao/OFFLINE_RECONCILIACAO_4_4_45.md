# 4.4.45 — conciliação diária (prévia)
Depende da 4.4.43 e da 4.4.44. SQL 40 requer o SQL 39 e as dependências existentes (localização, jornada, taxas, perfil e fechamento de pagamento). Não executar em produção sem homologação, backup e verificação das versões efetivamente instaladas.

## O que muda
- Central de Comando → Registros offline → Conciliação diária: data de trabalho (fuso America/Sao_Paulo), visão própria ou equipe (admin total), análise de sequência, pausas, horas líquidas, comparação de missões e evidências.
- A análise ordena por ocorrência declarada e ordem local, nunca por chegada. Missões completas sem sinais de conflito geram minutos indicativos; intervalos que se sobrepõem contam uma única vez. A comparação de possíveis participantes é exclusiva da administração e não declara vencedores.
- O servidor pode lançar uma jornada oficial inteira após confirmação explícita de um administrador total, com justificativa e verificação independente dos horários. A prévia identificada por hash deve continuar idêntica no momento da aplicação. A importação usa os horários originais e pausas, sem alterar o relógio do servidor nem criar pontos sintéticos.
- Somente jornada fechada no mesmo dia, iniciada do zero, de um lote sem lacunas até a saída, com horários coerentes, perfil ativo/fixo sujeito ao ponto e sem geofence exigida, jornada oficial/overlap ou folha fechada. Situações diferentes continuam em revisão e nos ajustes próprios do ponto. Não é uma validação certificada de localização/horário.
- A gravação é transacional, com ledger privado, IDs dos eventos, vínculo ao ponto e travas por conta/folha. Reenvio, nova evidência tardia ou exclusão do registro original não reaplicam o lançamento. Um administrador poderá fazer um novo ajuste manual explícito se o original tiver sido excluído. Push convencional de entrada/saída não é emitido na importação retroativa.
- O XP da jornada passa a refletir o registro oficial pelo cálculo existente (incluindo as atividades oficiais já presentes). Não gera novos intervalos de atividade, tarefas concluídas ou bônus de missões offline. Uma versão seguinte precisa reconciliar o estado/histórico das missões e seus intervalos de XP; sem GPS, não há aplicação automática de jornada em empresas que exigem localização.
- Envio nativo tenta novamente erros temporários com intervalos de 15s, 30s, 60s, 120s e 300s. Não insiste em negativas de permissão, eventos inválidos ou recibos incompatíveis. Troca de conta/offline cancela o agendamento. Depois da sincronização, atualiza a cópia se inscrita e disponível.
- Corrige a preparação do teste real de ranking: instância descartável vazia, porque o teste já cria a estrutura legada e instala as dependências. Não altera o pipeline de publicação nem as migrações de produção.

## Homologação
1. Em ambiente de teste, aplicar SQL 39 e 40 na ordem após as dependências; executar advisors e validações num Supabase real isolado. Verificar também o legado bigint.
2. Dois celulares em modo avião, com jornada fechada e missões coincidentes; sincronizar em ordem inversa. Validar horários, lacunas, comparação administrativa e estado das evidências.
3. Tentar conciliar quando GPS exigido, relógio alterado, folha fechada, diária, ponto existente e lote incompleto: negar a gravação. Conferir usuários de outra empresa/perfis comuns.
4. Em jornada elegível, conferir fontes independentes, lançar, reconsultar ponto, relatórios e ranking; repetir a mesma confirmação, enviar evidência tardia e testar exclusão/correção administrativa. O XP oficial de missões continua inalterado.
5. Testar APK em dispositivo real, reinício, retomada de conexão e troca de conta. A versão ainda não é publicada em produção.
