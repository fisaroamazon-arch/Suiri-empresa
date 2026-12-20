package br.com.suiri.empresa;

import android.app.Activity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import org.json.JSONArray;
import org.json.JSONObject;
import java.text.DateFormat;
import java.util.Date;
import java.util.HashSet;
import java.util.Set;
import java.util.function.BooleanSupplier;

/** Local projection of declared actions. No Auth session, XP, approval, or official time record. */
final class OfflineWork {
    private final Activity activity;
    private final JSONObject snapshot;
    private final OfflineJournal journal;
    private final BooleanSupplier allowed;
    private final ScrollView scroll;
    private final LinearLayout content;
    private String selected = null;
    private boolean aguardandoGps;
    private Runnable cancelarLeitura;
    void cancelarGps(){if(cancelarLeitura!=null)cancelarLeitura.run();cancelarLeitura=null;aguardandoGps=false;}
    private JSONArray rows;

    OfflineWork(Activity activity,JSONObject snapshot,OfflineJournal journal,BooleanSupplier allowed) throws Exception {
        this.activity=activity;this.snapshot=snapshot;this.journal=journal;this.allowed=allowed;
        scroll=new ScrollView(activity);content=new LinearLayout(activity);content.setOrientation(LinearLayout.VERTICAL);
        int pad=Math.round(16*activity.getResources().getDisplayMetrics().density);
        content.setPadding(pad,pad,pad,pad);scroll.addView(content);
        render();
    }
    View view(){return scroll;}
    private void label(String text,boolean strong){
        TextView t=new TextView(activity);t.setText(text);t.setTextSize(strong?17:14);
        if(strong)t.setTypeface(null,android.graphics.Typeface.BOLD);
        t.setPadding(0,8,0,8);content.addView(t);
    }
    private void button(String text,Runnable run){
        Button b=new Button(activity);b.setAllCaps(false);b.setText(text);
        b.setLayoutParams(new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.WRAP_CONTENT));
        b.setOnClickListener(v->run.run());content.addView(b);
    }
    private void message(String value){Toast.makeText(activity,value,Toast.LENGTH_LONG).show();}
    private void safeRender(){
        try{render();}catch(Exception error){content.removeAllViews();label("Não foi possível ler os registros locais. Nenhum registro foi apagado.",true);}
    }
    private String point(){
        String p=snapshot.optString("ponto_estado","indisponivel");
        for(int i=0;i<rows.length();i++){
            JSONObject e=rows.optJSONObject(i).optJSONObject("evento");
            switch(e.optString("tipo")){
                case "ponto_entrada":case "ponto_retorno":p="aberto";break;
                case "ponto_pausa":p="pausado";break;
                case "ponto_saida":p="fechado";break;
            }
        }
        return p;
    }
    private final class Mission {
        final JSONObject m;
        String state;
        boolean responsible,participant,paused,blocked;
        final Set<String> done=new HashSet<>();
        Mission(JSONObject m)throws Exception{
            this.m=m;state=m.getString("status_code");responsible=m.optBoolean("responsavel");
            participant=m.optBoolean("participa");paused=m.optBoolean("pausada");blocked=m.optBoolean("bloqueada");
            JSONArray items=m.getJSONArray("itens");
            for(int i=0;i<items.length();i++){JSONObject item=items.getJSONObject(i);if(item.optBoolean("concluido"))done.add(item.getString("id"));}
            for(int i=0;i<rows.length();i++){
                JSONObject e=rows.getJSONObject(i).getJSONObject("evento");
                if(!m.getString("id").equals(e.optString("tarefa")))continue;
                switch(e.optString("tipo")){
                    case "missao_inicio":state="em_andamento";responsible=true;participant=true;paused=false;break;
                    case "missao_apoio_inicio":state="em_andamento";participant=true;responsible=false;paused=false;break;
                    case "missao_apoio_fim":state="apoio_fim_local";participant=false;break;
                    case "missao_pausa":paused=true;break;
                    case "missao_retorno":paused=false;break;
                    case "subtarefa_concluir":done.add(e.optString("item"));break;
                    case "missao_fim":state="fim_local";break;
                }
            }
        }
        boolean obligations()throws Exception{
            if(!m.optBoolean("itens_completos"))return false;
            JSONArray items=m.getJSONArray("itens");
            for(int i=0;i<items.length();i++){
                JSONObject item=items.getJSONObject(i);
                if(m.optBoolean("checklist_obrigatorio",true)&&!item.optBoolean("opcional")&&!done.contains(item.getString("id")))return false;
            }return true;
        }
        String status(){if(paused&&state.equals("em_andamento"))return "Pausada";
            switch(state){case "pendente":return "Pendente";case "em_andamento":return "Em andamento";case "fim_local":return "Conclusão registrada localmente";case "apoio_fim_local":return "Apoio registrado localmente";default:return "Aguardando aprovação";}}
    }
    private Mission mission(String id)throws Exception{
        JSONArray missions=snapshot.getJSONArray("missoes");
        for(int i=0;i<missions.length();i++){
            JSONObject m=missions.getJSONObject(i);if(id.equals(m.optString("id")))return new Mission(m);
        }return null;
    }
    private boolean pointOK(){String p=point();return p.equals("dispensado")||p.equals("aberto");}
    private boolean anyActiveMission()throws Exception{
        JSONArray a=snapshot.getJSONArray("missoes");
        for(int i=0;i<a.length();i++){Mission m=new Mission(a.getJSONObject(i));if(m.state.equals("em_andamento")&&m.participant&&!m.paused)return true;}
        return false;
    }

    private boolean can(String type,Mission m,JSONObject item)throws Exception{
        if(m==null){
            if(snapshot.optBoolean("ponto_bloqueado"))return false;
            String p=point();
            switch(type){
                case "ponto_entrada":return p.equals("sem_registro");
                case "ponto_pausa":return p.equals("aberto")&&!anyActiveMission();
                case "ponto_retorno":return p.equals("pausado");
                case "ponto_saida":return (p.equals("aberto")||p.equals("pausado"))&&!anyActiveMission();
                default:return false;
            }
        }
        if(m.blocked||!pointOK())return false;
        if(type.equals("missao_inicio"))return m.state.equals("pendente")&&m.m.optBoolean("pode_iniciar");
        boolean fluxo=m.m.optInt("fluxo_missao")==2;
        if(type.equals("missao_apoio_inicio"))return fluxo&&m.state.equals("pendente")&&m.m.optBoolean("pode_apoiar");
        if(!m.state.equals("em_andamento"))return false;
        if(type.equals("missao_pausa"))return m.responsible&&!m.paused;
        if(type.equals("missao_retorno"))return m.responsible&&m.paused;
        if(type.equals("missao_apoio_fim"))return fluxo&&m.participant&&!m.responsible&&!m.paused;
        if(type.equals("missao_fim"))return m.responsible&&!m.paused&&(m.obligations()||(fluxo&&m.m.optBoolean("itens_completos")));
        return type.equals("subtarefa_concluir")&&m.participant&&!m.paused&&item!=null
            &&!item.optString("id").isEmpty()&&!m.done.contains(item.optString("id"));
    }
    private void capture(String type,String missionId,String itemId){
        if(aguardandoGps||!allowed.getAsBoolean())return;
        long ocorrido=System.currentTimeMillis(),elapsed=android.os.SystemClock.elapsedRealtime();
        if(snapshot.optBoolean("gps_exigido")&&("ponto_entrada".equals(type)||"ponto_saida".equals(type))){
            aguardandoGps=true;
            message("Buscando localização GPS por até 15 segundos…");
            cancelarLeitura=OfflineLocation.capture(activity,snapshot.optString("gps_regra"),elapsed,gps->{
                aguardandoGps=false;registrar(type,missionId,itemId,ocorrido,elapsed,gps);
            });
        }else registrar(type,missionId,itemId,ocorrido,elapsed,null);
    }
    private void registrar(String type,String missionId,String itemId,long ocorrido,long elapsed,JSONObject gps){
        try{
            if(!allowed.getAsBoolean()){message("Acesso expirado. Conecte-se para preparar nova cópia.");return;}
            rows=journal.forLot(snapshot);
            Mission m=missionId==null?null:mission(missionId);
            if(missionId!=null&&m==null)return;
            JSONObject item=null;
            if(m!=null&&itemId!=null){
                JSONArray items=m.m.getJSONArray("itens");
                for(int i=0;i<items.length();i++){JSONObject candidate=items.getJSONObject(i);if(itemId.equals(candidate.optString("id"))){item=candidate;break;}}
                if(item==null)return;
            }
            if(!can(type,m,item))return;
            journal.append(snapshot,type,m==null?null:m.m,item,ocorrido,elapsed,gps);
            message(gps!=null&&gps.optBoolean("indisponivel")?"GPS indisponível: registro salvo para revisão.":"Registro salvo neste aparelho · pendente de conferência.");
            safeRender();
        }catch(Exception error){message("Não foi possível salvar. Nenhuma ação foi confirmada; confira a fila.");}
    }
    private void pointButton(String text,String type)throws Exception{
        if(can(type,null,null))button(text,()->capture(type,null,null));
    }
    private void missionButton(String text,String type,Mission m)throws Exception{
        if(can(type,m,null))button(text,()->capture(type,m.m.optString("id"),null));
    }
    private void render()throws Exception{
        rows=journal.forLot(snapshot);content.removeAllViews();
        label(snapshot.getString("nome")+" · "+snapshot.getString("nomeEmpresa"),true);
        label("Cópia: "+DateFormat.getDateTimeInstance().format(new Date(snapshot.getLong("salvo"))),false);
        int pending=0;for(int i=0;i<rows.length();i++)if(!rows.getJSONObject(i).getBoolean("enviado"))pending++;
        label(pending+" ação(ões) ainda não enviada(s) desta cópia. Tudo aqui é provisório até conferência; não altera XP nem ponto oficial.",false);
        int boot=android.provider.Settings.Global.getInt(activity.getContentResolver(),android.provider.Settings.Global.BOOT_COUNT,-1);
        if(boot<0||boot!=snapshot.optInt("boot",-2))label("Aparelho reiniciado ou relógio não confirmado. Registros existentes preservados; novas ações exigem revisão de horário.",true);
        if(selected==null){
            String p=point();
            String status=p.equals("aberto")?"Em jornada":p.equals("pausado")?"Em descanso":p.equals("fechado")?"Saída registrada":p.equals("dispensado")?"Dispensado":p.equals("sem_registro")?"Sem entrada":"Indisponível";
            label("Livro ponto · "+status,true);
            if(snapshot.optBoolean("ponto_bloqueado"))label("Há registro anterior aguardando revisão.",false);
            if(p.equals("aberto")&&anyActiveMission())label("Pause ou conclua suas missões antes de registrar descanso ou saída.",false);
            pointButton("Registrar entrada • provisória","ponto_entrada");
            pointButton("Registrar pausa • provisória","ponto_pausa");
            pointButton("Registrar retorno • provisório","ponto_retorno");
            pointButton("Registrar saída • provisória","ponto_saida");
            label("Minhas missões",true);
            JSONArray a=snapshot.getJSONArray("missoes");
            if(a.length()==0)label("Nenhuma missão na cópia.",false);
            for(int i=0;i<a.length();i++){
                Mission m=new Mission(a.getJSONObject(i));
                button(m.m.getString("titulo")+" · "+m.status(),()->{selected=m.m.optString("id");safeRender();scroll.scrollTo(0,0);});
            }
            if(snapshot.optBoolean("limitado"))label("Cópia limitada. Consulte online para a lista completa.",false);
        }else{
            Mission m=mission(selected);if(m==null){selected=null;render();return;}
            button("Voltar às missões",()->{selected=null;safeRender();scroll.scrollTo(0,0);});
            label(m.m.getString("titulo")+" · "+m.status(),true);
            if(m.blocked)label("Há evidência desta missão aguardando revisão.",false);
            if(!pointOK())label("Registre a entrada ou o retorno antes das ações de missão.",false);
            if(m.m.optBoolean("recorrente"))label("Rotina · ocorrência da cópia atual. Nova ocorrência exige sincronização.",false);
            missionButton("Iniciar missão • provisório","missao_inicio",m);
            if(can("missao_apoio_inicio",m,null))button("Apoiar esta missão • provisório",()->new android.app.AlertDialog.Builder(activity)
                .setTitle("Registrar apoio").setMessage("Use apenas se um colega já iniciou esta missão na empresa. O apoio será conferido junto aos registros desse colega.")
                .setNegativeButton("Cancelar",null).setPositiveButton("Registrar apoio",(d,w)->capture("missao_apoio_inicio",selected,null)).show());
            missionButton("Pausar missão","missao_pausa",m);
            missionButton("Retomar missão","missao_retorno",m);
            JSONArray a=m.m.getJSONArray("itens");
            for(int i=0;i<a.length();i++){
                JSONObject item=a.getJSONObject(i);String id=item.getString("id");
                String text=(m.done.contains(id)?"✓ ":"○ ")+item.getString("texto")+(item.optBoolean("opcional")?" (opcional)":"");
                if(can("subtarefa_concluir",m,item))button("Concluir: "+text,()->capture("subtarefa_concluir",selected,id));
                else label(text,false);
            }
            if(!m.m.optBoolean("itens_completos"))label("Checklist incompleto na cópia. Finalização bloqueada.",false);
            if(can("missao_apoio_fim",m,null))button("Confirmar participação até a conclusão",()->new android.app.AlertDialog.Builder(activity)
                .setTitle("Confirmar apoio").setMessage("Confirme somente depois de o responsável concluir de fato a missão. A confirmação não acrescenta XP depois da conclusão.")
                .setNegativeButton("Cancelar",null).setPositiveButton("Confirmar",(d,w)->capture("missao_apoio_fim",selected,null)).show());
            if(can("missao_fim",m,null)){
                if(m.obligations())missionButton("Finalizar missão • provisório","missao_fim",m);
                else button("Solicitar conclusão para conferência",()->new android.app.AlertDialog.Builder(activity)
                    .setTitle("Checklist de equipe").setMessage("Use somente se os colegas já concluíram os itens restantes. A missão não será concluída oficialmente sem todas as subtarefas obrigatórias confirmadas.")
                    .setNegativeButton("Cancelar",null).setPositiveButton("Registrar pedido",(d,w)->capture("missao_fim",selected,null)).show());
            }
        }
    }
}
