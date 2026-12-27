(() => {
    'use strict';
    const campos = [
        ['contribuicoes','Contribuições da semana','Total de horas trabalhadas e de missões concluídas. Você escolhe no Família se deseja mostrar esses totais às pessoas da sua casa.'],
        ['missoes','Missões e subtarefas','Títulos, data de conclusão e participação. Só entram as subtarefas feitas pela pessoa.'],
        ['tempo','Tempo em atividade','Duração de cada missão autorizada e total diário sem contar as pausas.'],
        ['xp','XP profissional','Metade do XP do tempo validado em missões. A pontuação da empresa é preservada.'],
        ['financeiro','Salário, consumo e vales','Salário-base, fechamento e descontos na data do pagamento. Para diaristas, somente os valores fechados.'],
        ['folgas','Dias de folga','Datas dos próximos 31 dias, incluindo hoje, para sugestões de lazer.'],
        ['retroativo','Histórico de até 90 dias','Inclui atividades e registros financeiros anteriores ao vínculo nas categorias selecionadas.'],
        ['estatisticas','Retrospectivas anuais','Permite guardar totais mensais de atividade por mais de 90 dias, sem títulos ou valores financeiros.']
    ];
    const todos = campos.map(c=>c[0]);
    const el = (tag,classe,texto) => {
        const node = document.createElement(tag);
        if (classe) node.className=classe;
        if (texto) node.textContent=texto;
        return node;
    };
    const botao=(texto,tipo='button',classe='btn-secundario')=>{
        const b=el('button',classe,texto);b.type=tipo;return b;
    };
    const selecionados=form=>Array.from(form.querySelectorAll('input[name="campo"]:checked'),i=>i.value);
    const temDados=opcoes=>opcoes.some(c=>todos.includes(c) && !['retroativo','estatisticas'].includes(c));
    function resumoSemanal(semanas) {
        const secao=el('section','familia-semanas');
        secao.append(el('h3','','Suas contribuições no trabalho'));
        const data=dia=>dia.slice(5).split('-').reverse().join('/');
        for (const [i,s] of semanas.slice(0,2).entries()) {
            const linha=el('div','familia-semana');
            const periodo=data(s.inicio)+' a '+data(s.fim);
            const minutos=Number.isFinite(s.segundos_trabalhados)?Math.floor(s.segundos_trabalhados/60):null;
            const horas=minutos===null?'Sem ponto fechado':Math.floor(minutos/60)+'h '+String(minutos%60).padStart(2,'0')+'min';
            const missoes=s.missoes_concluidas+(s.missoes_concluidas===1?' missão':' missões');
            linha.append(el('small','',(i===0?'Esta semana':'Semana anterior')+' · '+periodo+(s.parcial?' · Parcial':'')),
                el('strong','',horas),el('span','',missoes));
            secao.append(linha);
        }
        secao.append(el('p','familia-nota','De segunda a domingo. Contamos os turnos encerrados, com as pausas descontadas. Os detalhes do ponto são privados.'));
        return secao;
    }
    function opcoes(permissoes,marcados) {
        const lista=el('div','familia-opcoes');
        for(const [chave,nome,descricao] of campos) {
            if (!permissoes.includes(chave)) continue;
            const label=el('label'), check=el('input'), texto=el('span');
            check.type='checkbox';check.name='campo';check.value=chave;check.checked=marcados.includes(chave);
            texto.append(el('strong','',nome),el('small','',descricao));
            label.append(check,texto);
            lista.append(label);
        }
        return lista;
    }

    function montar(grupo,empresa) {
        const bloco=grupo.querySelector('.suiri-config-corpo');
        bloco.classList.add('familia-painel');
        let sequencia=0;
        function render(r,avisar='') {
            const form=el('form'),estado=el('p','familia-aviso',avisar);
            estado.setAttribute('role','status');
            const titulo=el('div','familia-resumo');
            const dia=el('input'),ciclo=el('select');
            if (typeof dadosEmpresaAtual!=='undefined' && dadosEmpresaAtual?.cnpj===null) {
                bloco.replaceChildren(el('p','familia-nota','O vínculo com o Suíri Família requer uma empresa com CNPJ.'));
                return;
            }
            const conectado=!!r.conectado_em;
            if (empresa) {
                titulo.append(el('strong','','Calendário de pagamento'),el('p','',
                    'Defina quando a renda e os descontos aparecem no Família. O fechamento continua no Financeiro.'));
                const grade=el('div','familia-grade'),a=el('label','','Dia do pagamento'),b=el('label','','Mês do pagamento');
                dia.type='number';dia.min=1;dia.max=31;dia.step=1;dia.placeholder='1 a 31';dia.inputMode='numeric';
                dia.value=r.dia??'';dia.name='dia';
                ciclo.append(new Option('Mês seguinte','1'),new Option('Mesmo mês','0'));ciclo.value=r.seguinte?'1':'0';
                a.append(dia);b.append(ciclo);grade.append(a,b);
                form.append(grade,el('p','familia-nota','Em meses mais curtos, vale o último dia. Fechamentos anteriores mantêm a data original.'),
                    el('h3','','Dados que a empresa permite compartilhar'),
                    el('p','familia-nota','Cada pessoa decide o que autoriza. Desmarque todas as opções para desativar a integração.'),
                    opcoes(todos,r.permitido));
            } else {
                titulo.append(el('strong','',conectado?'Conta vinculada':'Vincular ao Suíri Família'));
                if (conectado) {
                    titulo.append(el('p','',r.destino+' · desde '+new Date(r.conectado_em).toLocaleDateString('pt-BR')));
                } else {
                    titulo.append(el('p','','No seu celular, abra o perfil no Suíri Família, escolha “Vincular Suíri Empresa” e informe o CNPJ. Confirme sua conta na página do Empresa.'));
                }
                if (!temDados(r.permitido)) {
                    bloco.replaceChildren(titulo,el('p','familia-nota','A empresa ainda não liberou o compartilhamento. Você pode voltar aqui depois.'),estado);
                    return;
                }
                if (r.permitido.includes('financeiro')&&r.dia) {
                    titulo.append(el('p','','Pagamento no dia '+r.dia+(r.seguinte?' do mês seguinte.':' do mesmo mês.')));
                }
                if (conectado && r.autorizado.includes('contribuicoes') && r.resumo_semanal?.length) {
                    form.append(resumoSemanal(r.resumo_semanal));
                }
                form.append(el('h3','',conectado?'Dados compartilhados':'O que você deseja compartilhar?'),
                    el('p','familia-nota',conectado?'Reduções valem ao salvar. Para incluir novas categorias, desvincule e confirme novamente no Família.':
                        'Salve suas escolhas aqui ou confirme diretamente na página de autorização. Somente você verá os detalhes no Família.'),
                    opcoes(conectado?r.autorizado:r.permitido,conectado?r.autorizado:r.preferencia));
            }
            const salvar=botao(empresa?'Salvar regras da empresa':conectado?'Salvar permissões':'Salvar minhas escolhas','submit','btn-principal');
            form.append(salvar);
            if (!empresa && conectado) {
                const sair=botao('Desvincular Suíri Família');
                sair.addEventListener('click',()=>{
                    if (confirm('Parar o compartilhamento com o Suíri Família?')) enviar('desvincular',{},'Vínculo encerrado.');
                });
                form.append(sair);
            }
            form.addEventListener('submit',evt=>{
                evt.preventDefault();
                const escolha=selecionados(form);
                if (escolha.length && !temDados(escolha)) {
                    estado.textContent='Selecione ao menos uma categoria de dados ou desmarque todas.';return;
                }
                if (empresa && escolha.includes('financeiro') && !dia.value) {
                    estado.textContent='Informe o dia do pagamento.';dia.focus();return;
                }
                if (empresa && r.permitido.some(c=>!escolha.includes(c)) &&
                    !confirm('As permissões retiradas também serão canceladas nos vínculos ativos. Continuar?')) return;
                if (!empresa && conectado && !escolha.length && !confirm('Desvincular o Suíri Família?')) return;
                enviar(empresa?'empresa':'pessoal',empresa?{dia:dia.value||null,seguinte:ciclo.value==='1',campos:escolha}:
                    {campos:escolha},'Alterações salvas.');
            });
            bloco.replaceChildren(titulo,form,estado);
        }
        async function enviar(acao='consultar',dados={},mensagem) {
            if(!grupo.open||grupo.hidden||!usuarioAtual?.id||!empresaAtualId) return;
            const iteracao=++sequencia,uid=usuarioAtual.id,emp=empresaAtualId;
            const vigente=()=>grupo.open && !grupo.hidden && sequencia===iteracao && usuarioAtual?.id===uid && empresaAtualId===emp;
            const aviso=el('p','familia-aviso',acao==='consultar'?'Carregando preferências…':'Salvando…');
            aviso.setAttribute('role','status');bloco.replaceChildren(aviso);
            try {
                const {data,error}=await cliente.rpc('suiri_familia_preferencias_v1',{p_acao:acao,p_dados:dados});
                if (!vigente()) return;
                if (error||!data||!Array.isArray(data.permitido)||(empresa&&!data.admin)) throw error;
                render(data,mensagem);
            } catch {
                if (!vigente()) return;
                aviso.textContent='Não foi possível confirmar as permissões. Confira a conexão e tente novamente.';
                const repetir=botao('Consultar de novo');
                repetir.addEventListener('click',()=>enviar());
                bloco.append(repetir);
            }
        }
        grupo.addEventListener('toggle',()=>{
            if (grupo.open) enviar();
            else {sequencia++;bloco.replaceChildren();}
        });
        return ()=>{sequencia++;bloco.replaceChildren();if(grupo.open) enviar();};
    }
    window.suiriFamilia={montar,opcoes,selecionados,temDados};
})();
