const titles: Record<string, string> = {
  mural: "Novo aviso no mural",
  mensagem: "Nova mensagem direta",
  inteligente: "Suíri Inteligente: atenção necessária",
  vencimento: "Conta próxima do vencimento",
  atraso: "Conta em atraso",
  pagamento: "Pagamento registrado",
  tarefaInicio: "Tarefa iniciada",
  tarefaFim: "Tarefa concluída",
  pontoEntrada: "Entrada registrada",
  pontoSaida: "Saída registrada",
  pontoPausa: "Pausa do expediente iniciada",
  pontoRetorno: "Retorno da pausa registrado",
  consumo: "Consumo registrado",
  revisao: "Atualização de consumo",
  pedido: "Atualização de reposição",
  aprovacao: "Nova aprovação pendente",
};

type ContaServico = { project_id: string; client_email: string; private_key: string };
const acoes: Record<string, string> = {
  tarefaInicio: "iniciou uma tarefa",
  tarefaFim: "finalizou uma tarefa",
  pontoEntrada: "iniciou o expediente",
  pontoSaida: "finalizou o expediente",
  pontoPausa: "pausou o expediente",
  pontoRetorno: "retornou da pausa",
};

type Conteudo = { referencia?: string; nome?: string; tarefa?: string; horario?: string; instante?: string };
type Entrega = {
  id: string; reserva: string; token: string; sessao: string;
  categoria: string; evento: string; instante: string; conteudo?: Conteudo | null;
};

// Mesma chave no APK, inclusive quando os fusos de dois instantes equivalentes diferem.
function chaveDoAviso(tipo: string, ref: string) {
    const partes = /^(tarefaInicio|pontoPausa|pontoRetorno)$/.test(tipo) && /^([^:]+):(.+)$/.exec(ref);
    if (partes && Number.isFinite(Date.parse(partes[2]))) ref = partes[1] + ':' + Date.parse(partes[2]);
    return tipo + ':' + ref;
}

const horarioBrasil = new Intl.DateTimeFormat("pt-BR", {
  hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo"
});

function textoDoEvento(evento: Entrega) {
  if (evento.categoria === "teste") {
    return { titulo: "Teste de push do Suíri", detalhe: "O Android recebeu a notificação enviada pelo servidor." };
  }
  const titulo = titles[evento.categoria];
  const acao = acoes[evento.categoria];
  if (!titulo) return null;
  if (!acao || !evento.conteudo) {
    const ref = evento.conteudo?.referencia || "";
    const status = ref.split(":").pop();
    const data = ref.match(/:(\d{4})-(\d\d)-(\d\d)(?::hoje)?$/);
    const vencimento = data ? data[3] + "/" + data[2] + "/" + data[1] : "";
    const revisao = status === "pendente" ? "Consumo aguardando aprovação"
      : status === "aprovado" ? "Consumo aprovado" : status === "recusado" ? "Consumo recusado" : titulo;
    const assuntos: Record<string, string> = {
      revisao,
      vencimento: status === "hoje" ? "Conta vence hoje" : titulo,
      pedido: status === "comprado" ? "Reposição comprada" : status === "pendente" ? "Pedido de reposição pendente" : titulo,
    };
    // Mensagens privadas, nomes de fornecedores e valores ficam no app.
    const orientacoes: Record<string, string> = {
      mural: "Um novo comunicado está disponível. Toque para conferir o mural.",
      mensagem: "Abra o Suíri para ler sua mensagem privada.",
      inteligente: "Abra o Suíri para conferir o motivo e a ação recomendada na Central.",
      vencimento: "Confira o pagamento em Contas.",
      atraso: "Revise a pendência em Contas.",
      pagamento: "Confira o registro em Contas pagas.",
      consumo: "Um lançamento foi registrado. Confira o item e o valor em Consumo.",
      revisao: status === "pendente" ? "Revise o item, a quantidade e o valor antes de decidir." : "Confira a decisão em Meu consumo.",
      pedido: status === "comprado" ? "A compra foi confirmada. Confira os itens." : "Veja o pedido na área de compras.",
      aprovacao: "Uma solicitação da equipe aguarda sua decisão. Toque para revisar.",
    };
    const instante = Date.parse(evento.instante);
    const quando = vencimento && ["vencimento","atraso"].includes(evento.categoria)
      ? "Vencimento em " + vencimento : Number.isFinite(instante) ? "Às " + horarioBrasil.format(instante) : "";
    return { titulo: assuntos[evento.categoria] || titulo,
      detalhe: [quando, orientacoes[evento.categoria] || "Confira o registro no Suíri."].filter(Boolean).join(" · ") };
  }
  const { nome, tarefa, horario } = evento.conteudo;
  return {
    titulo: nome ? nome + " " + acao : titulo,
    detalhe: [tarefa, horario && "Às " + horario].filter(Boolean).join("\n")
      || "Abra o Suíri Empresa para ver os detalhes.",
  };
}

const enc = new TextEncoder();
const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
const codificar = (data: unknown) => base64url(enc.encode(JSON.stringify(data)));

async function credencialGoogle(conta: ContaServico) {
  const destino = "https://oauth2.googleapis.com/token";
  const agora = Math.floor(Date.now() / 1000);
  const mensagem = codificar({ alg: "RS256", typ: "JWT" }) + "." + codificar({
    iss: conta.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: destino, iat: agora, exp: agora + 3300,
  });
  const pkcs8 = Uint8Array.from(
    atob(conta.private_key.replace(/-----[^-]+-----|\s/g, "")), c => c.charCodeAt(0)
  );
  const chave = await crypto.subtle.importKey(
    "pkcs8", pkcs8, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]
  );
  const assinatura = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", chave, enc.encode(mensagem));
  const resposta = await fetch(destino, {
    method: "POST", signal: AbortSignal.timeout(10000),
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: mensagem + "." + base64url(new Uint8Array(assinatura)),
    }),
  });
  if (!resposta.ok) throw new Error("Não foi possível autenticar no Google.");
  const { access_token } = await resposta.json();
  if (typeof access_token !== "string") throw new Error("Resposta de autenticação incompleta.");
  return access_token;
}

let credencial: { projeto: string; token: string; feitaEm: number } | undefined;
async function google(conta: ContaServico) {
  if (credencial?.projeto === conta.project_id && Date.now() - credencial.feitaEm < 45 * 60000) {
    return credencial.token;
  }
  const token = await credencialGoogle(conta);
  credencial = { projeto: conta.project_id, token, feitaEm: Date.now() };
  return token;
}

async function entregar(endereco: string, token: string, evento: Entrega) {
  try {
    const texto = textoDoEvento(evento);
    if (!texto) return "rejeitado";
    const resposta = await fetch(endereco, {
      method: "POST", signal: AbortSignal.timeout(10000),
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ message: {
        token: evento.token,
        data: {
          id: evento.categoria + ":push:" + evento.evento,
          chave: evento.conteudo?.referencia
            ? chaveDoAviso(evento.categoria, evento.conteudo.referencia) : evento.categoria + ":push:" + evento.evento,
          categoria: evento.categoria,
          ...texto,
          sessao: evento.sessao,
          instante: String(Date.parse(evento.conteudo?.instante || evento.instante) || 0),
        },
        android: { priority: "high", ttl: evento.categoria === "teste" ? "120s" : "3600s" },
      } }),
    });
    if (resposta.ok) return "enviado";
    const erro = await resposta.json().catch(() => null);
    if (erro?.error?.details?.some((causa: { errorCode?: string }) => causa.errorCode === "UNREGISTERED")) {
      return "expirado";
    }
    if (resposta.status === 429 || resposta.status >= 500 || [401, 403, 404].includes(resposta.status)) {
      if (resposta.status === 401) credencial = undefined;
      return "repetir";
    }
    return "rejeitado";
  } catch {
    return "repetir";
  }
}

Deno.serve(async request => {
  const segredo = Deno.env.get("SUIRI_PUSH_WORKER_SECRET");
  if (request.method !== "POST" || !segredo || request.headers.get("x-suiri-worker") !== segredo) {
    return new Response(null, { status: 403 });
  }
  const supabase = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const contaJson = Deno.env.get("SUIRI_FIREBASE_SERVICE_ACCOUNT");
  if (!supabase || !serviceKey || !contaJson) return new Response(null, { status: 503 });

  async function rpc<T>(nome: string, dados: Record<string, unknown> = {}): Promise<T> {
    const resposta = await fetch(supabase + "/rest/v1/rpc/" + nome, {
      method: "POST", signal: AbortSignal.timeout(10000),
      headers: { apikey: serviceKey!, Authorization: "Bearer " + serviceKey, "Content-Type": "application/json" },
      body: JSON.stringify(dados),
    });
    if (!resposta.ok) throw new Error("Falha na fila de notificações.");
    if (resposta.status === 204) return null as T;
    return await resposta.json();
  }

  try {
    const conta = JSON.parse(contaJson) as ContaServico;
    if (!/^[a-z0-9-]{4,60}$/.test(conta.project_id)) return new Response(null, { status: 503 });
    if (new URL(request.url).searchParams.get("lembretes") === "1") await rpc("suiri_push_lembretes_v1");
    const token = await google(conta);
    const fila = await rpc<Entrega[]>("suiri_push_reservar_v1");
    const endpoint = "https://fcm.googleapis.com/v1/projects/" + conta.project_id + "/messages:send";
    const resumo: Record<string, number> = {};
    for (let i = 0; i < fila.length; i += 8) {
      await Promise.all(fila.slice(i, i + 8).map(async evento => {
        const resultado = await entregar(endpoint, token, evento);
        await rpc("suiri_push_confirmar_v1", {
          p_id: evento.id, p_reserva: evento.reserva, p_resultado: resultado, p_token: evento.token,
        });
        resumo[resultado] = (resumo[resultado] || 0) + 1;
      }));
    }
    return Response.json(resumo);
  } catch {
    console.error("O envio de notificações do Suíri não pôde ser concluído.");
    return new Response(null, { status: 503 });
  }
});
