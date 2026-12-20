# 4.4.47 — candidato integrado Offline First

Inclui integralmente as revisões #55–#59 em ordem. Os testes de homologação usam dados sintéticos.

## Portões de publicação
1. Aprovar a suíte web/Android, teste integrado 39–43 em Supabase local descartável usando Auth e Data API, assinatura do APK e compatibilidade de atualização.
2. Homologar Android: desbloqueio, validade/relógio, reinício, persistência da fila, troca de conta, GPS, envio fora de ordem em dois aparelhos, ponto, missão coletiva, rotinas, XP, conflitos e quiosque. Não usar dados reais para gerar casos de teste.
3. Antes da implantação, verificar backup/recuperação e compatibilidade do esquema em privado. Aplicar as migrações 39 → 40 → 41 → 42 → 43 apenas após os testes passarem e autorização apropriada. Fazer checagem posterior de RLS, RPCs e gatilhos; em caso de falha não publicar. Não reaplicar migrações legadas.
4. Publicar apenas conteúdo e APK aprovados, mantendo assinatura/pacote e incrementando versionCode. Conferir recursos públicos e APK contra os artefatos aprovados.

## Limites
A autenticação local não equivale a sessão Supabase. Modo quiosque e primeiro login exigem rede. Horários e GPS são evidências, não atestação. A conciliação requer conferência administrativa; casos ambíguos seguem para revisão. Gerar um candidato não autoriza implantação automática.

**Homologação física:** usar os roteiros `OFFLINE_ACESSO_4_4_43.md`, `OFFLINE_OPERACOES_4_4_44.md`, `OFFLINE_RECONCILIACAO_4_4_45.md`, `OFFLINE_MISSOES_GPS_4_4_46.md` e `OFFLINE_COLETIVAS_4_4_47.md`.
