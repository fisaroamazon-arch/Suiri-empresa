(() => {
'use strict';
const languages={"pt-BR": "Português (Brasil)", "en-US": "English (US)", "es-419": "Español (Latinoamérica)", "pt-PT": "Português (Portugal)", "es-ES": "Español (España)", "fr-FR": "Français (France)", "de-DE": "Deutsch (Deutschland)"},
 words={
    "Acesso da equipe":["Team sign-in", "Acceso del equipo", "Acesso da equipa", "Acceso del equipo", "Accès de l’équipe", "Team-Anmeldung"],
    "Seu nome":["Your name", "Tu nombre", "O seu nome", "Tu nombre", "Votre nom", "Ihr Name"],
    "Senha":["Password", "Contraseña", "Palavra-passe", "Contraseña", "Mot de passe", "Passwort"],
    "Sua senha":["Your password", "Tu contraseña", "A sua palavra-passe", "Tu contraseña", "Votre mot de passe", "Ihr Passwort"],
    "Mostrar":["Show", "Mostrar", "Mostrar", "Mostrar", "Afficher", "Anzeigen"],
    "Ocultar":["Hide", "Ocultar", "Ocultar", "Ocultar", "Masquer", "Ausblenden"],
    "Entrar":["Sign in", "Iniciar sesión", "Iniciar sessão", "Iniciar sesión", "Se connecter", "Anmelden"],
    "Esqueci minha senha":["Forgot password?", "Olvidé mi contraseña", "Esqueci-me da palavra-passe", "Olvidé mi contraseña", "Mot de passe oublié", "Passwort vergessen"],
    "Criar conta":["Create account", "Crear cuenta", "Criar conta", "Crear cuenta", "Créer un compte", "Konto erstellen"],
    "Criar Minha Conta":["Create my account", "Crear mi cuenta", "Criar a minha conta", "Crear mi cuenta", "Créer mon compte", "Mein Konto erstellen"],
    "Já tem conta? Entrar":["Already registered? Sign in", "¿Ya tienes cuenta? Inicia sesión", "Já tem conta? Inicie sessão", "¿Ya tienes cuenta? Inicia sesión", "Déjà inscrit ? Se connecter", "Schon registriert? Anmelden"],
    "Autenticando...":["Signing in…", "Iniciando sesión…", "A iniciar sessão…", "Iniciando sesión…", "Connexion…", "Anmeldung…"],
    "Dados inválidos. Verifique e tente novamente.":["Check your details and try again.", "Revisa los datos e inténtalo de nuevo.", "Verifique os dados e tente novamente.", "Revisa los datos e inténtalo de nuevo.", "Vérifiez vos identifiants et réessayez.", "Bitte überprüfen Sie Ihre Angaben."],
    "Informe seu nome, e-mail e uma senha de pelo menos 8 caracteres.":["Enter your name, email and a password of at least 8 characters.", "Indica tu nombre, correo y una contraseña de al menos 8 caracteres.", "Indique o nome, o e-mail e uma palavra-passe com pelo menos 8 caracteres.", "Indica tu nombre, correo y una contraseña de al menos 8 caracteres.", "Indiquez votre nom, votre e-mail et un mot de passe de 8 caractères minimum.", "Name, E-Mail und ein Passwort mit mindestens 8 Zeichen eingeben."],
    "Confirme o e-mail e entre para continuar.":["Confirm your email and sign in to continue.", "Confirma tu correo e inicia sesión.", "Confirme o e-mail e inicie sessão.", "Confirma tu correo e inicia sesión.", "Confirmez votre e-mail et connectez-vous.", "Bestätigen Sie Ihre E-Mail und melden Sie sich an."],
    "Não foi possível concluir. Tente novamente.":["Could not finish. Try again.", "No se pudo completar. Vuelve a intentarlo.", "Não foi possível concluir. Tente novamente.", "No se pudo completar. Vuelve a intentarlo.", "Échec de l’opération. Réessayez.", "Vorgang fehlgeschlagen. Bitte erneut versuchen."],
    "Trocar usuário":["Switch user", "Cambiar usuario", "Mudar de utilizador", "Cambiar usuario", "Changer de compte", "Konto wechseln"],
    "Mostrar senha":["Show password", "Mostrar contraseña", "Mostrar palavra-passe", "Mostrar contraseña", "Afficher le mot de passe", "Passwort anzeigen"],
    "Ocultar senha":["Hide password", "Ocultar contraseña", "Ocultar palavra-passe", "Ocultar contraseña", "Masquer le mot de passe", "Passwort ausblenden"],
    "Pede senha":["Password required", "Requiere contraseña", "Requer palavra-passe", "Requiere contraseña", "Mot de passe requis", "Passwort erforderlich"],
    "Pede e-mail e senha":["Email and password required", "Requiere correo y contraseña", "Requer e-mail e palavra-passe", "Requiere correo y contraseña", "E-mail et mot de passe requis", "E-Mail und Passwort erforderlich"],
    "Voltar à equipe":["Back to team", "Volver al equipo", "Voltar à equipa", "Volver al equipo", "Retour à l’équipe", "Zurück zum Team"],
    "Buscar na equipe":["Search team", "Buscar en el equipo", "Pesquisar na equipa", "Buscar en el equipo", "Rechercher dans l’équipe", "Team durchsuchen"],
    "Conta atual":["Current account", "Cuenta actual", "Conta atual", "Cuenta actual", "Compte actuel", "Aktuelles Konto"],
    "Nome ou setor":["Name or department", "Nombre o área", "Nome ou secção", "Nombre o área", "Nom ou service", "Name oder Abteilung"],
    "E-mail da conta":["Account email", "Correo de la cuenta", "E-mail da conta", "Correo de la cuenta", "E-mail du compte", "E-Mail-Adresse"],
    "Tentar novamente":["Try again", "Reintentar", "Tentar novamente", "Reintentar", "Réessayer", "Erneut versuchen"],
    "Missão":["Tasks", "Tareas", "Tarefas", "Tareas", "Tâches", "Aufgaben"],
    "Central de Comando":["Control center", "Centro de control", "Centro de controlo", "Centro de control", "Centre de contrôle", "Leitstelle"],
    "Ao vivo":["Live", "En vivo", "Em direto", "En vivo", "En direct", "Live"],
    "Gestão":["Management", "Gestión", "Gestão", "Gestión", "Gestion", "Verwaltung"],
    "Relatórios":["Reports", "Informes", "Relatórios", "Informes", "Rapports", "Berichte"],
    "Equipe":["Team", "Equipo", "Equipa", "Equipo", "Équipe", "Team"],
    "Perfil":["Profile", "Perfil", "Perfil", "Perfil", "Profil", "Profil"],
    "Ajustes":["Settings", "Ajustes", "Definições", "Ajustes", "Paramètres", "Einstellungen"],
    "Minha empresa":["My company", "Mi empresa", "A minha empresa", "Mi empresa", "Mon entreprise", "Mein Unternehmen"],
    "Livro ponto":["Time clock", "Registro horario", "Registo de assiduidade", "Registro horario", "Pointage", "Zeiterfassung"],
    "Iniciar expediente":["Clock in", "Iniciar jornada", "Registar entrada", "Iniciar jornada", "Pointer l’arrivée", "Einstempeln"],
    "Pausar turno":["Start break", "Iniciar pausa", "Iniciar pausa", "Iniciar pausa", "Commencer la pause", "Pause beginnen"],
    "Encerrar turno":["Clock out", "Terminar turno", "Registar saída", "Terminar turno", "Pointer le départ", "Ausstempeln"],
    "Retomar turno":["End break", "Reanudar turno", "Retomar turno", "Reanudar turno", "Reprendre le travail", "Pause beenden"],
    "Avisos":["Notices", "Avisos", "Avisos", "Avisos", "Annonces", "Mitteilungen"],
    "Solicitações":["Requests", "Solicitudes", "Pedidos", "Solicitudes", "Demandes", "Anfragen"],
    "Temas":["Themes", "Temas", "Temas", "Temas", "Thèmes", "Designs"],
    "Sair":["Sign out", "Salir", "Terminar sessão", "Salir", "Se déconnecter", "Abmelden"],
    "Voltar":["Back", "Volver", "Voltar", "Volver", "Retour", "Zurück"],
    "Continuar":["Continue", "Continuar", "Continuar", "Continuar", "Continuer", "Weiter"],
    "Fuso horário":["Time zone", "Zona horaria", "Fuso horário", "Zona horaria", "Fuseau horaire", "Zeitzone"],
    "Opcional":["Optional", "Opcional", "Opcional", "Opcional", "Facultatif", "Optional"],
    "Convite":["Invitation", "Invitación", "Convite", "Invitación", "Invitation", "Einladung"],
    "Cole o link do convite":["Paste your invitation link", "Pega el enlace de invitación", "Cole a ligação do convite", "Pega el enlace de invitación", "Collez le lien d’invitation", "Einladungslink einfügen"],
    "Abra o convite enviado pela empresa.":["Open the invitation from your company.", "Abre la invitación de tu empresa.", "Abra o convite da empresa.", "Abre la invitación de tu empresa.", "Ouvrez l’invitation de votre entreprise.", "Öffnen Sie die Einladung Ihres Unternehmens."],
    "Confira os dados ou use um convite.":["Check the details or use an invitation.", "Revisa los datos o usa una invitación.", "Verifique os dados ou use um convite.", "Revisa los datos o usa una invitación.", "Vérifiez les informations ou utilisez une invitation.", "Angaben prüfen oder Einladung nutzen."],
    "Escolha o país":["Select country", "Elige el país", "Escolha o país", "Elige el país", "Choisir le pays", "Land wählen"],
    "Consultar":["Look up", "Consultar", "Consultar", "Consultar", "Rechercher", "Suchen"],
    "Somente registro empresarial. Não informe dados pessoais.":["Business registration only. Do not enter personal ID numbers.", "Solo registro empresarial. No ingreses datos personales.", "Apenas registo empresarial. Não indique dados pessoais.", "Solo registro empresarial. No ingreses datos personales.", "Immatriculation de l’entreprise uniquement. Aucune donnée personnelle.", "Nur Unternehmensdaten. Keine persönlichen Angaben."],
    "Cadastro manual sem CNPJ":["Manual entry without CNPJ", "Registro manual sin CNPJ", "Registo manual sem CNPJ", "Registro manual sin CNPJ", "Saisie sans CNPJ", "Manuell ohne CNPJ"],
    "Confirmar e criar":["Confirm and create", "Confirmar y crear", "Confirmar e criar", "Confirmar y crear", "Confirmer et créer", "Bestätigen und erstellen"],
    "Horário da empresa":["Company time", "Hora de la empresa", "Hora da empresa", "Hora de la empresa", "Heure de l’entreprise", "Unternehmenszeit"],
    "Explorar demonstração":["Explore demo", "Explorar demo", "Explorar demonstração", "Explorar demo", "Explorer la démo", "Demo ansehen"],
    "Privacidade":["Privacy", "Privacidad", "Privacidade", "Privacidad", "Confidentialité", "Datenschutz"],
    "Excluir conta":["Delete account", "Eliminar cuenta", "Eliminar conta", "Eliminar cuenta", "Supprimer le compte", "Konto löschen"],
    "Aparência":["Appearance", "Apariencia", "Aspeto", "Apariencia", "Apparence", "Darstellung"],
    "Modo de cor":["Color mode", "Modo de color", "Modo de cor", "Modo de color", "Mode de couleur", "Farbmodus"],
    "Claro":["Light", "Claro", "Claro", "Claro", "Clair", "Hell"],
    "Escuro":["Dark", "Oscuro", "Escuro", "Oscuro", "Sombre", "Dunkel"],
    "Conferir GPS sem registrar ponto":["Check GPS without clocking in", "Comprobar GPS sin registrar entrada", "Verificar GPS sem registar entrada", "Comprobar GPS sin registrar entrada", "Vérifier le GPS sans pointer", "GPS ohne Zeitbuchung prüfen"],
    "Verificando a senha…":["Checking password…", "Verificando contraseña…", "A verificar a palavra-passe…", "Verificando contraseña…", "Vérification du mot de passe…", "Passwort wird geprüft…"],
    "Não foi possível entrar na conta selecionada. Confira os dados e a conexão.":["Unable to sign in. Check your details and connection.", "No se pudo iniciar sesión. Revisa tus datos y la conexión.", "Verifique os dados e a ligação.", "No se pudo iniciar sesión. Revisa tus datos y la conexión.", "Connexion impossible. Vérifiez vos identifiants et votre connexion.", "Anmeldung fehlgeschlagen. Angaben und Verbindung prüfen."],
    "Usar outra conta":["Use another account", "Usar otra cuenta", "Usar outra conta", "Usar otra cuenta", "Utiliser un autre compte", "Anderes Konto verwenden"],
    "Não foi possível consultar. Confira o registro.":["Lookup failed. Check the number.", "No se encontró el registro. Revisa el número.", "Não foi possível consultar. Verifique o registo.", "No se encontró el registro. Revisa el número.", "Recherche impossible. Vérifiez le numéro.", "Abfrage fehlgeschlagen. Nummer prüfen."],
    "Idioma":["Language", "Idioma", "Idioma", "Idioma", "Langue", "Sprache"],
    "Automático":["Automatic", "Automático", "Automático", "Automático", "Automatique", "Automatisch"],
    "Como você vai usar o Suíri?":["How will you use Suíri?", "¿Cómo vas a usar Suíri?", "Como vai utilizar o Suíri?", "¿Cómo vas a usar Suíri?", "Comment utiliserez-vous Suíri ?", "Wie möchten Sie Suíri nutzen?"],
    "Criar uma empresa":["Set up a company", "Crear una empresa", "Criar uma empresa", "Crear una empresa", "Créer une entreprise", "Unternehmen einrichten"],
    "Trabalhar por conta própria":["Work independently", "Trabajar por cuenta propia", "Trabalhar por conta própria", "Trabajar por cuenta propia", "Travailler à mon compte", "Selbstständig arbeiten"],
    "Entrar por convite":["Join by invitation", "Unirme por invitación", "Entrar por convite", "Unirme por invitación", "Rejoindre sur invitation", "Per Einladung beitreten"],
    "País de operação":["Country of operation", "País de operación", "País de atividade", "País de actividad", "Pays d’activité", "Land der Tätigkeit"],
    "Registro da empresa":["Company registration", "Registro de la empresa", "Registo da empresa", "Registro de la empresa", "Immatriculation de l’entreprise", "Unternehmensregister"],
    "Cadastro manual":["Enter details manually", "Registro manual", "Registo manual", "Registro manual", "Saisie manuelle", "Manuell eingeben"],
    "Consultar CNPJ":["Look up CNPJ", "Consultar CNPJ", "Consultar CNPJ", "Consultar CNPJ", "Rechercher le CNPJ", "CNPJ abfragen"],
    "Ramo de atividade":["Industry", "Sector de actividad", "Setor de atividade", "Sector de actividad", "Secteur d’activité", "Branche"],
    "Escolha o ramo":["Choose an industry", "Elige un sector", "Escolha o setor", "Elige un sector", "Choisir un secteur", "Branche wählen"],
    "Restaurante":["Restaurant", "Restaurante", "Restaurante", "Restaurante", "Restaurant", "Restaurant"],
    "Mercado":["Grocery store", "Tienda de comestibles", "Mercearia", "Tienda de alimentación", "Épicerie", "Lebensmittelgeschäft"],
    "Hotelaria":["Hospitality", "Hotelería", "Hotelaria", "Hostelería", "Hôtellerie", "Hotellerie"],
    "Outro":["Other", "Otro", "Outro", "Otro", "Autre", "Sonstige"],
    "Escolher depois":["Choose later", "Elegir después", "Escolher mais tarde", "Elegir más tarde", "Choisir plus tard", "Später auswählen"],
    "Use o convite da empresa. Você não precisa informar documentos nem escolher o ramo.":["Use your company invitation. You won't need to enter an ID or choose an industry.", "Usa la invitación de tu empresa. No necesitas ingresar documentos ni elegir el sector.", "Use o convite da empresa. Não precisa de indicar documentos nem de escolher o setor.", "Usa la invitación de tu empresa. No necesitas indicar documentos ni elegir el sector.", "Utilisez l’invitation de votre entreprise. Aucun justificatif ni choix de secteur requis.", "Nutzen Sie die Einladung Ihres Unternehmens. Sie brauchen keinen Ausweis und müssen keine Branche auswählen."],
    "Comece com seu nome profissional, sem documento pessoal.":["Start with your business name. No personal ID required.", "Empieza con tu nombre comercial, sin documentos personales.", "Comece pelo nome profissional, sem documentos pessoais.", "Empieza con tu nombre comercial, sin documentos personales.", "Commencez avec votre nom professionnel, sans pièce d’identité.", "Beginnen Sie mit Ihrem Geschäftsnamen. Kein Ausweis erforderlich."],
    "Nome da empresa":["Company name", "Nombre de la empresa", "Nome da empresa", "Nombre de la empresa", "Nom de l’entreprise", "Unternehmensname"],
    "Registro local":["Local registration", "Registro local", "Registo local", "Registro local", "Registre local", "Lokales Register"],
    "Conecte-se à internet para entrar com Google.":["Go online to sign in with Google.", "Conéctate para acceder con Google.", "Ligue-se à Internet para iniciar sessão com o Google.", "Conéctate para iniciar sesión con Google.", "Connectez-vous à Internet pour utiliser Google.", "Für die Google-Anmeldung ist Internet erforderlich."],
    "Não foi possível entrar com Google. Tente novamente ou use seu e-mail.":["Google sign-in failed. Try again or use your email.", "No se pudo acceder con Google. Reintenta o usa tu correo.", "Não foi possível iniciar sessão com o Google. Tente novamente ou use o e-mail.", "No se pudo iniciar sesión con Google. Reintenta o usa tu correo.", "Connexion Google impossible. Réessayez ou utilisez votre e-mail.", "Google-Anmeldung fehlgeschlagen. Erneut versuchen oder E-Mail verwenden."],
    "Entrar com Google":["Sign in with Google", "Acceder con Google", "Iniciar sessão com o Google", "Iniciar sesión con Google", "Se connecter avec Google", "Mit Google anmelden"],
    "Moeda da empresa":["Company currency", "Moneda de la empresa", "Moeda da empresa", "Moneda de la empresa", "Devise de l’entreprise", "Unternehmenswährung"],
    "Nome profissional":["Business name", "Nombre comercial", "Nome profissional", "Nombre comercial", "Nom professionnel", "Geschäftsname"],
    "Convite para a equipe":["Team invitation", "Invitación al equipo", "Convite para a equipa", "Invitación al equipo", "Invitation à rejoindre l’équipe", "Teameinladung"],
    "Aceitar convite":["Accept invitation", "Aceptar invitación", "Aceitar convite", "Aceptar invitación", "Accepter l’invitation", "Einladung annehmen"],
    "Enviar confirmação por e-mail":["Send confirmation email", "Enviar correo de confirmación", "Enviar e-mail de confirmação", "Enviar correo de confirmación", "Envoyer l’e-mail de confirmation", "Bestätigung per E-Mail senden"],
    "Entrar com outra conta":["Sign in with another account", "Iniciar sesión con otra cuenta", "Iniciar sessão com outra conta", "Iniciar sesión con otra cuenta", "Utiliser un autre compte", "Mit einem anderen Konto anmelden"],
    "Voltar ao acesso normal":["Back to sign-in", "Volver al inicio de sesión", "Voltar ao início de sessão", "Volver al inicio de sesión", "Retour à la connexion", "Zurück zur Anmeldung"],
    "Confirme seu e-mail para aceitar o convite.":["Confirm your email to accept the invitation.", "Confirma tu correo para aceptar la invitación.", "Confirme o e-mail para aceitar o convite.", "Confirma tu correo para aceptar la invitación.", "Confirmez votre e-mail pour accepter l’invitation.", "Bestätigen Sie Ihre E-Mail, um die Einladung anzunehmen."],
    "Abra o link enviado ao seu e-mail neste navegador. Depois volte ao convite e toque em Aceitar.":["Open the email link in this browser. Then return here and accept the invitation.", "Abre el enlace del correo en este navegador. Después vuelve y acepta la invitación.", "Abra a ligação do e-mail neste navegador. Depois volte e aceite o convite.", "Abre el enlace del correo en este navegador. Después vuelve y acepta la invitación.", "Ouvrez le lien reçu par e-mail dans ce navigateur. Revenez ensuite accepter l’invitation.", "Öffnen Sie den Link aus der E-Mail in diesem Browser. Kehren Sie dann zurück und nehmen Sie die Einladung an."],
    "Carregando a equipe…":["Loading team…", "Cargando equipo…", "A carregar a equipa…", "Cargando equipo…", "Chargement de l’équipe…", "Team wird geladen…"],
    "Não foi possível carregar a equipe.":["Could not load the team.", "No se pudo cargar el equipo.", "Não foi possível carregar a equipa.", "No se pudo cargar el equipo.", "Chargement de l’équipe impossible.", "Team konnte nicht geladen werden."],
    "Nenhuma outra conta disponível na equipe.":["No other team accounts available.", "No hay otras cuentas en el equipo.", "Não há outras contas na equipa.", "No hay otras cuentas en el equipo.", "Aucun autre compte dans l’équipe.", "Keine weiteren Teamkonten verfügbar."],
    "Conecte-se à internet para trocar de usuário.":["Go online to switch users.", "Conéctate a Internet para cambiar de usuario.", "Ligue-se à Internet para mudar de utilizador.", "Conéctate a Internet para cambiar de usuario.", "Connectez-vous à Internet pour changer de compte.", "Zum Kontowechsel ist eine Internetverbindung erforderlich."],
    "Entrar com outro e-mail":["Use another email", "Usar otro correo", "Usar outro e-mail", "Usar otro correo", "Utiliser une autre adresse e-mail", "Andere E-Mail verwenden"],
    "Ninguém encontrado para esta busca.":["No one found.", "No se encontraron personas.", "Não foram encontrados resultados.", "No se encontraron personas.", "Aucun résultat.", "Keine Treffer."],
    "Use a senha do Suíri. Nunca digite a senha do Google aqui.":["Use your Suíri password. Never enter your Google password here.", "Usa tu contraseña de Suíri. Nunca escribas aquí tu contraseña de Google.", "Use a palavra-passe do Suíri. Nunca introduza aqui a do Google.", "Usa tu contraseña de Suíri. Nunca escribas aquí tu contraseña de Google.", "Utilisez votre mot de passe Suíri. Ne saisissez jamais votre mot de passe Google ici.", "Nutzen Sie Ihr Suíri-Passwort. Geben Sie hier niemals Ihr Google-Passwort ein."],
    "Para trocar de usuário no quiosque, defina uma senha própria do Suíri.":["Set a separate Suíri password to switch accounts at the kiosk.", "Crea una contraseña de Suíri para cambiar de cuenta en el quiosco.", "Defina uma palavra-passe do Suíri para mudar de conta no quiosque.", "Crea una contraseña de Suíri para cambiar de cuenta en el quiosco.", "Créez un mot de passe Suíri pour changer de compte sur la borne.", "Legen Sie für den Kontowechsel am Terminal ein eigenes Suíri-Passwort fest."],
    "Seus dados e extrato":["Your details and statement", "Tus datos y movimientos", "Os seus dados e extrato", "Tus datos y movimientos", "Vos informations et votre relevé", "Ihre Daten und Abrechnung"],
    "Editar perfil":["Edit profile", "Editar perfil", "Editar perfil", "Editar perfil", "Modifier le profil", "Profil bearbeiten"],
    "Foto de perfil":["Profile photo", "Foto de perfil", "Fotografia de perfil", "Foto de perfil", "Photo de profil", "Profilfoto"],
    "Salvar WhatsApp":["Save WhatsApp number", "Guardar número de WhatsApp", "Guardar número de WhatsApp", "Guardar número de WhatsApp", "Enregistrer le numéro WhatsApp", "WhatsApp-Nummer speichern"],
    "Nova senha":["New password", "Nueva contraseña", "Nova palavra-passe", "Nueva contraseña", "Nouveau mot de passe", "Neues Passwort"],
    "Confirmar nova senha":["Confirm new password", "Confirmar nueva contraseña", "Confirmar nova palavra-passe", "Confirmar nueva contraseña", "Confirmer le mot de passe", "Neues Passwort bestätigen"],
    "Atualizar senha":["Update password", "Actualizar contraseña", "Atualizar palavra-passe", "Actualizar contraseña", "Modifier le mot de passe", "Passwort aktualisieren"],
    "A senha deve ter no mínimo 8 caracteres.":["Use at least 8 characters.", "Usa al menos 8 caracteres.", "Use pelo menos 8 caracteres.", "Usa al menos 8 caracteres.", "Utilisez au moins 8 caractères.", "Mindestens 8 Zeichen erforderlich."],
    "As senhas não coincidem.":["Passwords do not match.", "Las contraseñas no coinciden.", "As palavras-passe não coincidem.", "Las contraseñas no coinciden.", "Les mots de passe ne correspondent pas.", "Die Passwörter stimmen nicht überein."],
    "Sua senha foi atualizada com sucesso!":["Password updated.", "Contraseña actualizada.", "Palavra-passe atualizada.", "Contraseña actualizada.", "Mot de passe mis à jour.", "Passwort aktualisiert."],
    "Registrar entrada":["Clock in", "Registrar entrada", "Registar entrada", "Registrar entrada", "Pointer l’arrivée", "Einstempeln"],
    "Expediente Concluído.":["Shift completed.", "Turno finalizado.", "Turno concluído.", "Turno finalizado.", "Service terminé.", "Schicht beendet."],
    "Verificando turno…":["Checking shift…", "Verificando turno…", "A verificar o turno…", "Verificando turno…", "Vérification du service…", "Schicht wird geprüft…"],
    "Entrada às {hora}":["Clocked in at {hora}", "Entrada a las {hora}", "Entrada às {hora}", "Entrada a las {hora}", "Arrivée à {hora}", "Eingestempelt um {hora}"],
    "Em descanso · {hora}":["On break · {hora}", "En pausa · {hora}", "Em pausa · {hora}", "En pausa · {hora}", "En pause · {hora}", "Pause · {hora}"],
    "Entrada {hora} · A sincronizar":["Clocked in at {hora} · Sync pending", "Entrada {hora} · Sincronización pendiente", "Entrada às {hora} · A sincronizar", "Entrada {hora} · Sincronización pendiente", "Arrivée à {hora} · Synchronisation en attente", "Eingestempelt um {hora} · Synchronisierung ausstehend"],
    "Saída salva no aparelho. Aguardando sincronização.":["Clock-out saved on this device. Sync pending.", "Salida guardada en el dispositivo. Sincronización pendiente.", "Saída guardada no dispositivo. A aguardar sincronização.", "Salida guardada en el dispositivo. Sincronización pendiente.", "Départ enregistré sur cet appareil. Synchronisation en attente.", "Ausstempeln gespeichert. Synchronisierung ausstehend."],
    "Ausência Registrada (Falta)":["Absence recorded", "Ausencia registrada", "Falta registada", "Ausencia registrada", "Absence enregistrée", "Abwesenheit erfasst"],
    "Licença Médica (Atestado)":["Sick leave", "Baja médica", "Baixa médica", "Baja médica", "Arrêt maladie", "Krankmeldung"],
    "Dia de Descanso (Folga Semanal / Agendada)":["Day off", "Día de descanso", "Dia de folga", "Día de descanso", "Jour de repos", "Freier Tag"],
    "Dia de Descanso (Folga Semanal Fixa)":["Weekly day off", "Descanso semanal", "Folga semanal", "Descanso semanal", "Repos hebdomadaire", "Wöchentlicher Ruhetag"],
    "Tarefas do turno":["Shift tasks", "Tareas del turno", "Tarefas do turno", "Tareas del turno", "Tâches du service", "Schichtaufgaben"],
    "Nova tarefa":["New task", "Nueva tarea", "Nova tarefa", "Nueva tarea", "Nouvelle tâche", "Neue Aufgabe"],
    "Histórico de realizações":["Task history", "Historial de tareas", "Histórico de tarefas", "Historial de tareas", "Historique des tâches", "Aufgabenverlauf"],
    "Meu desempenho":["My performance", "Mi desempeño", "O meu desempenho", "Mi desempeño", "Mes résultats", "Meine Leistung"],
    "Histórico do dia":["Today’s activity", "Actividad del día", "Atividade do dia", "Actividad del día", "Activité du jour", "Tagesverlauf"],
    "Pedidos de reposição":["Restock requests", "Solicitudes de reposición", "Pedidos de reposição", "Solicitudes de reposición", "Demandes de réapprovisionnement", "Nachbestellungen"],
    "Funcionários":["Employees", "Personal", "Funcionários", "Personal", "Personnel", "Mitarbeitende"],
    "Resumo do mês":["Monthly summary", "Resumen mensual", "Resumo do mês", "Resumen mensual", "Bilan mensuel", "Monatsübersicht"],
    "Vales da equipe":["Team advances", "Anticipos del equipo", "Adiantamentos da equipa", "Anticipos del equipo", "Avances de l’équipe", "Vorschüsse im Team"],
    "Consumo da equipe":["Staff purchases", "Consumo del equipo", "Consumo da equipa", "Consumo del equipo", "Achats du personnel", "Personalverbrauch"],
    "Vales, consumo e acerto":["Advances, purchases and settlement", "Anticipos, consumo y liquidación", "Adiantamentos, consumos e acerto", "Anticipos, consumo y liquidación", "Avances, achats et règlement", "Vorschüsse, Einkäufe und Abrechnung"],
    "Recuperar Senha":["Reset password", "Restablecer contraseña", "Recuperar palavra-passe", "Restablecer contraseña", "Réinitialiser le mot de passe", "Passwort zurücksetzen"],
    "Agora":["Now", "Ahora", "Agora", "Ahora", "Maintenant", "Jetzt"],
    "Indicadores":["Metrics", "Indicadores", "Indicadores", "Indicadores", "Indicateurs", "Kennzahlen"],
    "Sincronização":["Sync", "Sincronización", "Sincronização", "Sincronización", "Synchronisation", "Synchronisierung"],
    "Aprovar consumos":["Approve purchases", "Aprobar consumos", "Aprovar consumos", "Aprobar consumos", "Approuver les achats", "Einkäufe genehmigen"],
    "Usar de novo":["Use again", "Volver a usar", "Usar novamente", "Volver a usar", "Réutiliser", "Erneut verwenden"],
    "Padaria e confeitaria":["Bakery and pastry shop", "Panadería y pastelería", "Padaria e pastelaria", "Panadería y pastelería", "Boulangerie et pâtisserie", "Bäckerei und Konditorei"],
    "Construção e manutenção":["Construction and maintenance", "Construcción y mantenimiento", "Construção e manutenção", "Construcción y mantenimiento", "Bâtiment et entretien", "Bau und Instandhaltung"],
    "Loja de conveniência":["Convenience store", "Tienda de conveniencia", "Loja de conveniência", "Tienda de conveniencia", "Supérette", "Kiosk"],
    "Loja de varejo":["Retail store", "Tienda minorista", "Loja de retalho", "Tienda minorista", "Commerce de détail", "Einzelhandel"],
    "Escritório e apoio administrativo":["Office and administration", "Oficina y administración", "Escritório e apoio administrativo", "Oficina y administración", "Bureau et administration", "Büro und Verwaltung"],
    "Salão de beleza e estética":["Beauty salon", "Salón de belleza", "Salão de beleza", "Salón de belleza", "Institut de beauté", "Kosmetikstudio"],
    "Oficina automotiva":["Auto repair shop", "Taller mecánico", "Oficina automóvel", "Taller mecánico", "Garage automobile", "Kfz-Werkstatt"],
};
const codes=Object.keys(languages), el=id=>document.getElementById(id);
function detect(preferences=navigator.languages || [navigator.language]){
    for(const lang of preferences){
        const [l,r]=lang.toLowerCase().split('-');
        const exact=codes.find(c=>c.toLowerCase()===lang.toLowerCase());
        if(exact)return exact;
        if(l==='pt')return r&&r!=='br'?'pt-PT':'pt-BR';
        if(l==='es')return 'es-419';
        const related=codes.find(c=>c.startsWith(l+'-'));
        if(related)return related;
    }
    return 'en-US';
}
let locale, pref, profile;
function read(key){try{return localStorage.getItem('suiri-locale:'+key)}catch{return null}}
function save(key,value){try{localStorage.setItem('suiri-locale:'+key,value)}catch{}}
function t(key){return words[key]?.[codes.indexOf(locale)-1]??key}
const pickers=[];
function mount(target,id){
    if(!target)return;
    const label=document.createElement('label'),select=document.createElement('select');
    label.className='idioma-suiri';select.dataset.suiriNativo='';select.id=id;
    label.append(document.createElement('span'),select);
    if(id==='idioma-entrada')el('login-logo-titulo').before(label);else target.prepend(label);
    pickers.push(select);
    select.onchange=()=>{
        const v=select.value;
        save(profile||'entrada',v);
        apply(v);
        if(profile && profile===usuarioAtual?.id && !['demo','revisao','teste'].includes(window.suiriConfig?.ambiente)){
            cliente.auth.updateUser({data:{suiri_locale:v}}).then(({error})=>{
                if(error)window.mostrarToast?.(t('Não foi possível concluir. Tente novamente.'),'erro');
            }).catch(()=>window.mostrarToast?.(t('Não foi possível concluir. Tente novamente.'),'erro'));
        }
    };
}
// Apenas textos próprios da interface. Não percorrer dados inseridos pela equipe.
const targets=[
 '#suiri-convite-titulo','#suiri-convite-receber button','#suiri-convite-info','#suiri-outra-conta',
 '#suiri-quiosque-sem-resultados','.suiri-editar-perfil summary','.suiri-editar-perfil label',
 '.suiri-editar-perfil button','#perfil-pagina-nome + p','#status-ponto','#status-ponto span',
 '#login-logo-titulo','#form-login label','#btn-entrar','#ver-senha','#link-esqueci-senha','#link-alternar-modo',
 '#play-demo button','#play-links a','#suiri-trocar-usuario small','#suiri-quiosque-titulo',
 '#suiri-quiosque label','#suiri-quiosque-form button','#suiri-quiosque-repetir','.suiri-quiosque-acesso',
 '#suiri-quiosque-atual small','#suiri-nav [data-tela-suiri] span:last-child','#suiri-menu-empresa span:last-child',
 '#suiri-menu-ajustes span:last-child','#suiri-tela-nome','#suiri-menu-contexto','#ponto-titulo',
 '#cartao-registro-ponto button','.suiri-acoes-topo button','.se-atalho','#config-visual-titulo',
 '#msg-erro','#suiri-quiosque-status','[data-rotulo-global]'
].join(',');
const originals=new WeakMap();
function localize(e){
    for(const node of e.childNodes){
        if(node.nodeType!==3)continue;
        const current=node.data.trim(),last=originals.get(node);
        const previous=last?.output===current;
        let key=previous?last.key:current, hour=previous?last.hour:null;
        if(!previous&&e.id==='status-ponto'){
            const parts=current.match(/^(?:Em descanso · |Entrada às |Entrada )(.+?)(?: · A sincronizar)?$/);
            if(parts){hour=parts[1];key=current.replace(hour,'{hora}')}
        }
        if(!Object.hasOwn(words,key))continue;
        const output=hour?t(key).replace('{hora}',hour):t(key);
        originals.set(node,{key,output,hour});
        if(output!==current)node.data=node.data.replace(current,output);
    }
}
function apply(v){
    pref=codes.includes(v)?v:'auto';
    locale=pref==='auto'?detect():pref;
    document.documentElement.lang=locale;
    for(const select of pickers){
        select.previousSibling.textContent='◎ '+t('Idioma');
        select.replaceChildren(new Option(t('Automático')+' · '+locale.slice(0,2).toUpperCase(),'auto'),
            ...Object.entries(languages).map(([val,label])=>new Option(label,val)));
        select.value=pref;
    }
    document.querySelectorAll(targets).forEach(localize);
    if(el('email'))el('email').placeholder=({'pt':'seu@email.com','es':'tu@correo.com','en':'you@example.com','de':'name@beispiel.de','fr':'nom@exemple.fr'})[locale.slice(0,2)];
    if(el('nome-cadastro'))el('nome-cadastro').placeholder=t('Seu nome');
    if(el('senha'))el('senha').placeholder=t('Sua senha');
    if(el('suiri-quiosque-busca'))el('suiri-quiosque-busca').placeholder=t('Nome ou setor');
    if(window.suiriConfig?.ambiente!=='demo')el('suiri-trocar-usuario')?.setAttribute('aria-label',t('Trocar usuário'));
    window.dispatchEvent(new Event('suiri-idioma'));
}
function entrar(user){
    profile=user?.id||null;
    apply(user?.user_metadata?.suiri_locale||read(profile)||read('entrada')||'auto');
}
mount(document.querySelector('#tela-login .card-login'),'idioma-entrada');
mount(document.querySelector('#suiri-config-conta .suiri-config-corpo')||el('config-visual'),'idioma-perfil');
apply(read('entrada')||'auto');
const observer=new MutationObserver(records=>{
    for(const {target,addedNodes} of records){
        const parent=target.nodeType===1?target:target.parentElement;
        if(parent?.matches(targets))localize(parent);
        for(const node of addedNodes)if(node.nodeType===1){
            if(node.matches(targets))localize(node);
            node.querySelectorAll(targets).forEach(localize);
        }
    }
});
for(const id of ['tela-login','suiri-quiosque','suiri-menu-lateral','suiri-tela-nome','suiri-menu-contexto','cartao-registro-ponto']){
    if(el(id))observer.observe(el(id),{childList:true,characterData:true,subtree:true});
}
window.addEventListener('languagechange',()=>{if(pref==='auto')apply('auto')});
window.suiriIdiomas={entrar,detect,t,get locale(){return locale},get escolha(){return pref}};
})();
