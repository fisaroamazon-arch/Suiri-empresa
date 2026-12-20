# Suíri Empresa 4.4.43 — entrada offline protegida, primeira entrega

Base oficial: 4.4.42 (2eae024ae7a5038691f61fa72e7daaf4fc13ef52). Sem migração do Supabase e sem alterar o fluxo da fila 4.4.42.

## Implementado

- APK Android, Configurações → Conta e aplicativo → Acesso offline. Inscrição voluntária exclusivamente para aparelho pessoal com bloqueio de tela seguro. Revalidar vínculo online antes e depois das consultas. Não guardar email, senha, tokens, permissões administrativas, finanças, documentos ou diretório da equipe na nova cópia.
- A cópia contém somente nome da pessoa/empresa, missões pessoais e disponíveis para seu setor (sem privilégios gerenciais), status e subtarefas resumidos e o estado do próprio Livro ponto. Limites de tamanho e quantidade. Indicação de data de captura e de possível truncamento.
- Após inscrição, a cópia pode ser renovada durante a inicialização online da mesma conta, ou manualmente nos ajustes. Falha de rede não renova a validade. A cópia pertence a uma única conta e empresa por aparelho; troca, logout, vínculo inválido e remoção explícita invalidam a cópia e sua chave, sem apagar a fila operacional existente.
- Arquivo privado excluído do backup; escrita atômica; AES-256-GCM por cópia, com chave de conteúdo nova e IV aleatório. A chave de conteúdo é protegida por RSA-OAEP SHA-256/MGF1 SHA-1; a chave privada fica no Android Keystore com autenticação do dispositivo requerida e validade curta. A chave pública pode proteger novas cópias sem pedir PIN a cada sincronização. O hash da identidade é associado criptograficamente à cópia. Não retornar texto descriptografado ao WebView: consulta em diálogo nativo após confirmação do bloqueio do aparelho. Fechar ao sair do primeiro plano, reconectar ou expirar; impedir captura de tela durante a visualização.
- Janela de até 24 h desde a última cópia confirmada online, com horário de parede e relógio monotônico durante o mesmo boot. Após reiniciar, o relógio de parede serve de referência: não é garantia contra manipulação de horário em todas as situações. A cópia é somente consultiva; nunca constitui nova sessão Auth, concede direitos, gera XP ou envia dados ao servidor.
- No início sem rede, exibir login e botão de acesso local imediatamente, sem aguardar renovação do token. Quando rede voltar, fechar consulta local e executar a validação normal. Navegador web e APKs antigos não recebem a função.

## Limites e critérios para publicar

Não confundir desbloqueio local com autenticação Supabase. Não suportar quiosque compartilhado offline. Ainda não persiste eventos novos de missão/ponto nesse modo, não recupera a interface administrativa offline nem envia dados sem sessão validada; a fila antiga permanece independente e ainda usa seu armazenamento anterior. Não há verificação de revogação à distância quando desconectado. O bloqueio do Android prova posse/autorização do aparelho, não identidade individual em telefone compartilhado.

Testes automatizados: validação do consentimento, dados mínimos, troca durante consultas pendentes, revogação, dispensa de missões, fechamento na reconexão, inicialização offline sem chamada Auth, quiosque, fila e permissões Android simuladas. CI deve compilar o Java e testar toda a base com dados sintéticos. Os testes em JS simulam a ponte; não demonstram o funcionamento real do Keystore.

Teste em Android físico antes de usar em produção: ativar bloqueio de tela, abrir a conta com internet, preparar cópia, modo avião, encerrar APK, reabrir, tocar Acesso offline, negar PIN e verificar que nada aparece; confirmar PIN, verificar nome/empresa, missões, subtarefas e ponto. Testar segundo plano, reiniciar aparelho, reconectar, confirmar revalidação, revogar vínculo enquanto offline (conferir rejeição ao voltar à rede), trocar conta após reconexão e testar ausência dos dados antigos. Testar relógio/expiração, adulteração do arquivo em dispositivo de teste, remoção/redefinição de bloqueio de tela. Não testar com dados reais de clientes. Comparar com versão 4.4.42 e verificar que a fila antiga permanece íntegra.

## Próxima etapa

Persistir uma réplica operacional transacional cifrada com eventos idempotentes e projeção local de missões/subtarefas, pausas e ponto; validação de permissões antes do replay, sincronização independente de operações e revisão de conflitos pela Central de Comando, preservando data de ocorrência e de recebimento. Priorizar trilha de auditoria e sincronização cronológica, não confiar apenas no relógio do dispositivo.

Referências: Android KeyGenParameterSpec.Builder (https://developer.android.com/reference/android/security/keystore/KeyGenParameterSpec.Builder), Android Keystore (https://developer.android.com/privacy-and-security/keystore), WebView native bridges (https://developer.android.com/privacy-and-security/risks/insecure-webview-native-bridges).
