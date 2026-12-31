package br.com.suiri.empresa;

import android.app.Activity;
import android.app.ActivityManager;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.os.BatteryManager;
import android.os.Build;
import android.os.PowerManager;
import com.google.android.play.core.assetpacks.AssetPackManager;
import com.google.android.play.core.assetpacks.AssetPackManagerFactory;
import com.google.android.play.core.assetpacks.AssetPackLocation;
import org.json.*;
import java.io.*;
import java.net.URL;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;

final class LocalAi {
    private static final String PACK="suiri_essencial";
    private static final boolean ENGINE;
    private static final String ENGINE_DETAIL;
    static {
        boolean ok=false;String detail="Arquitetura não compatível com o motor ARM64.";
        if(Arrays.asList(Build.SUPPORTED_ABIS).contains("arm64-v8a") && android.os.Process.is64Bit()){
            try{System.loadLibrary("suiri_ai");ok=true;detail="Motor carregado.";}catch(Throwable e){detail="Motor nativo: "+e.getClass().getSimpleName()+" — "+String.valueOf(e.getMessage()).substring(0,Math.min(300,String.valueOf(e.getMessage()).length()));}
        } ENGINE=ok;ENGINE_DETAIL=detail;
    }
    private static native byte[] generateNative(String file,String projector,byte[] prompt,byte[] image,int threads,int tokens);
    private static native void abortNative();
    private static native void resetNative();
    private final Activity activity;
    private final AssetPackManager packs;
    private final File dir;
    private JSONArray models=new JSONArray();
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private final AtomicBoolean busy=new AtomicBoolean(false);
    private volatile boolean cancelled=false;
    private volatile String active="",request="",result="",failure="",served="",phase="idle";
    private volatile long progress=0,total=0;
    private volatile boolean economic=false;
    private volatile String diagnostic="",catalogError="",packState="Consultando entrega do Google Play";
    private volatile long packProgress=0,packTotal=0,lastPackCheck=0;
    private com.google.android.play.core.assetpacks.AssetPackStateUpdateListener packListener;
    private final Map<String,String> verified=new HashMap<>();
    LocalAi(Activity a){
        activity=a;dir=new File(a.getNoBackupFilesDir(),"liquid-models");dir.mkdirs();
        AssetPackManager p=null;try{p=AssetPackManagerFactory.getInstance(a);}catch(Exception ignored){}packs=p;
        if(packs!=null){try{
            packListener=state->{if(PACK.equals(state.name()))updatePack(state);};
            packs.registerListener(packListener);refreshPack();
        }catch(Exception ignored){packState="Estado de entrega indisponível";}}
        try(InputStream in=a.getAssets().open("public/ia-modelos.json")){ByteArrayOutputStream out=new ByteArrayOutputStream();byte[] b=new byte[4096];int n;while((n=in.read(b))!=-1)out.write(b,0,n);models=new JSONArray(out.toString("UTF-8"));if(models.length()!=4)throw new IOException("Catálogo incompleto.");}catch(Exception e){catalogError="Catálogo de modelos não disponível: "+e.getClass().getSimpleName();}
    }
    private void updatePack(com.google.android.play.core.assetpacks.AssetPackState state){
        packProgress=state.bytesDownloaded();packTotal=state.totalBytesToDownload();
        switch(state.status()){
            case 1:packState="Entrega pendente";break;
            case 2:packState="Google Play está baixando";break;
            case 3:packState="Google Play está preparando os arquivos";break;
            case 4:packState="Pacote entregue";break;
            case 5:packState="Falha na entrega Google Play ("+state.errorCode()+")";break;
            case 6:packState="Entrega cancelada";break;
            case 7:packState="Aguardando Wi-Fi";break;
            case 8:packState="Pacote não instalado";break;
            case 10:packState="Aguardando confirmação no Google Play";break;
            default:packState="Pacote ainda não disponível";
        }
    }
    private void refreshPack(){
        long now=android.os.SystemClock.elapsedRealtime();if(packs==null||(lastPackCheck!=0&&now-lastPackCheck<5000))return;lastPackCheck=now;
        try{packs.getPackStates(Collections.singletonList(PACK)).addOnSuccessListener(states->{com.google.android.play.core.assetpacks.AssetPackState state=states.packStates().get(PACK);if(state!=null)updatePack(state);}).addOnFailureListener(e->packState="Entrega Google Play indisponível; use Baixar Essencial.");}catch(Exception e){packState="Entrega Google Play indisponível";}
    }
    boolean retryPack(){
        if(packs==null||downloaded("essential"))return false;
        try{packs.fetch(Collections.singletonList(PACK)).addOnSuccessListener(states->{com.google.android.play.core.assetpacks.AssetPackState state=states.packStates().get(PACK);if(state!=null)updatePack(state);}).addOnFailureListener(e->packState="Falha na entrega Google Play. Baixe os dados Essencial pelo botão.");return true;}catch(Exception e){return false;}
    }
    String lastError(){return diagnostic;}
    private boolean reject(String message){diagnostic=message;return false;}
    private JSONObject model(String id){for(int i=0;i<models.length();i++){JSONObject m=models.optJSONObject(i);if(m!=null&&id.equals(m.optString("id")))return m;}throw new IllegalArgumentException("Modelo inválido.");}
    private File folder(String id){return new File(dir,id);}
    private File file(String id,JSONObject f){
        if("essential".equals(id)&&packs!=null){try{AssetPackLocation loc=packs.getPackLocation(PACK);if(loc!=null){File x=new File(loc.assetsPath(),f.optString("name"));if(x.isFile())return x;}}catch(Exception ignored){}}
        return new File(folder(id),f.optString("name"));
    }
    private boolean downloaded(String id){try{JSONArray fs=model(id).getJSONArray("files");for(int i=0;i<fs.length();i++){JSONObject f=fs.getJSONObject(i);File x=file(id,f);if(!x.isFile()||x.length()!=f.getLong("size"))return false;}return fs.length()>0;}catch(Exception e){return false;}}
    private JSONObject metrics() throws Exception{
        ActivityManager am=activity.getSystemService(ActivityManager.class);ActivityManager.MemoryInfo mem=new ActivityManager.MemoryInfo();am.getMemoryInfo(mem);
        PowerManager pm=activity.getSystemService(PowerManager.class);
        Intent b=activity.registerReceiver(null,new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        int level=b==null?-1:b.getIntExtra(BatteryManager.EXTRA_LEVEL,-1),scale=b==null?-1:b.getIntExtra(BatteryManager.EXTRA_SCALE,-1),st=b==null?-1:b.getIntExtra(BatteryManager.EXTRA_STATUS,-1);
        int battery=level<0||scale<=0?-1:Math.round(level*100f/scale);
        boolean charging=st==BatteryManager.BATTERY_STATUS_CHARGING||st==BatteryManager.BATTERY_STATUS_FULL;
        int heat=Build.VERSION.SDK_INT>=29?pm.getCurrentThermalStatus():-1;
        boolean low=mem.lowMemory||mem.availMem<450L*1024*1024;
        boolean paused=low||heat>=3||(!charging&&battery>=0&&battery<=5);
        String reason=paused?(low?"Memória crítica":heat>=3?"Aquecimento elevado":"Bateria crítica"):"";
        boolean eco=!paused&&(heat>=2||pm.isPowerSaveMode()||(!charging&&battery>=0&&(battery<=20||economic&&battery<25)));
        economic=eco;
        if(eco)reason=heat>=2?"Aquecimento":pm.isPowerSaveMode()?"Economia de energia":"Bateria baixa";
        return new JSONObject().put("battery",battery).put("charging",charging).put("thermal",heat).put("ram",mem.totalMem).put("available",mem.availMem).put("free",dir.getUsableSpace()).put("paused",paused).put("economic",eco).put("reason",reason).put("wifi",wifi()).put("online",online());
    }
    private boolean online(){
        try{
            ConnectivityManager cm=activity.getSystemService(ConnectivityManager.class);
            NetworkCapabilities caps=cm.getNetworkCapabilities(cm.getActiveNetwork());
            return caps!=null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
        }catch(Exception e){return false;}
    }
    private boolean wifi(){try{ConnectivityManager cm=activity.getSystemService(ConnectivityManager.class);NetworkCapabilities caps=cm.getNetworkCapabilities(cm.getActiveNetwork());return caps!=null&&caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)&&!cm.isActiveNetworkMetered();}catch(Exception e){return false;}}
    private boolean fits(JSONObject m,JSONObject d){return d.optLong("ram")>=m.optLong("ramMin")&&d.optLong("available")>=m.optLong("freeRamMin");}
    String status(){
        try{
            JSONObject d=metrics();refreshPack();
            if(busy.get()&&(d.optBoolean("paused")||(d.optBoolean("economic")&&!"essential".equals(active)&&"generating".equals(phase))))cancel();
            JSONArray list=new JSONArray();
            for(int i=0;i<models.length();i++){JSONObject m=models.getJSONObject(i);String id=m.getString("id");JSONObject x=new JSONObject().put("id",id).put("label",m.getString("label")).put("bytes",m.getLong("bytes")).put("mb",(m.getLong("bytes")+999999)/1000000).put("ramMin",m.getLong("ramMin")).put("freeRamMin",m.getLong("freeRamMin")).put("installed",downloaded(id)).put("compatible",ENGINE&&fits(m,d));list.put(x);}
            return d.put("engine",ENGINE).put("engineDetail",ENGINE_DETAIL).put("catalogError",catalogError).put("diagnostic",diagnostic).put("packState",packState).put("packProgress",packProgress).put("packTotal",packTotal).put("models",list).put("busy",busy.get()).put("phase",phase).put("active",active).put("progress",progress).put("total",total).toString();
        }catch(Exception e){return "{\"engine\":false,\"engineDetail\":\"Falha ao consultar o estado do dispositivo\",\"models\":[]}";}
    }
    private void check() throws Exception{if(cancelled||Thread.currentThread().isInterrupted())throw new IOException("Operação cancelada.");JSONObject d=metrics();if(d.optBoolean("paused"))throw new IOException("IA pausada: "+d.optString("reason"));}
    private static String hex(byte[] b){StringBuilder s=new StringBuilder();for(byte v:b)s.append(String.format(Locale.ROOT,"%02x",v&255));return s.toString();}
    private void verify(File f,JSONObject entry) throws Exception{
        if(!f.isFile()||f.length()!=entry.getLong("size"))throw new IOException("Modelo incompleto.");
        String key=f.getAbsolutePath()+":"+f.length()+":"+f.lastModified();String hash=entry.getString("sha256");if(hash.equals(verified.get(key)))return;
        MessageDigest md=MessageDigest.getInstance("SHA-256");try(InputStream in=new BufferedInputStream(new FileInputStream(f))){byte[] b=new byte[1024*1024];int n;long k=0;while((n=in.read(b))!=-1){md.update(b,0,n);k+=n;if(k>=8*1024*1024){check();k=0;}}}
        if(!hex(md.digest()).equals(hash))throw new IOException("Integridade do modelo inválida. Remova e baixe novamente.");
        verified.put(key,hash);
    }
    private boolean begin(String id,String req,String next){
        if(!ENGINE)return reject(ENGINE_DETAIL);if(!busy.compareAndSet(false,true))return reject("Outra operação está em andamento.");
        diagnostic="";cancelled=false;resetNative();active=id;request=req;result="";failure="";served="";phase=next;progress=0;total=0;return true;
    }
    private void end(){active="";phase="idle";busy.set(false);}
    void cancel(){cancelled=true;if(ENGINE)abortNative();}
    String take(String id){
        try{if(!id.equals(request)||busy.get())return "";String out=new JSONObject().put("answer",result).put("error",failure).put("model",served).toString();result="";failure="";request="";return out;}catch(Exception e){return "";}
    }
    void clear(){cancel();result="";failure="";request="";}
    boolean fetch(String id,String req,boolean allowMetered){
        try{JSONObject m=model(id),d=metrics();if(!ENGINE)return reject(ENGINE_DETAIL);if(d.optBoolean("paused")||d.optInt("thermal")>=2)return reject("Download pausado: "+d.optString("reason"));
            if(!online())return reject("Sem conexão. Confira a rede e tente novamente.");
            if(!wifi()&&!allowMetered)return reject("A rede mudou. Confirme o uso de dados móveis ou conecte-se ao Wi-Fi.");
            if(d.optLong("free")<m.getLong("bytes")+300000000L)return reject("Armazenamento insuficiente para o download.");if(downloaded(id))return reject("Modelo já instalado. Remova para reinstalar.");
            if(!begin(id,req,"downloading"))return false;
            worker.execute(()->{try{
                JSONArray fs=m.getJSONArray("files");total=m.getLong("bytes");File target=folder(id);if(!target.isDirectory()&&!target.mkdirs())throw new IOException("Armazenamento indisponível.");
                for(int i=0;i<fs.length();i++){
                    JSONObject f=fs.getJSONObject(i);File dest=new File(target,f.getString("name"));
                    if(dest.isFile()){try{verify(dest,f);progress+=dest.length();continue;}catch(Exception e){checkDownload(allowMetered);if(!dest.delete())throw e;}}
                    download(f,dest,allowMetered);
                }
                result="Modelo baixado e verificado. Faça um teste antes de substituir outro modelo.";
            }catch(Exception e){failure=e.getMessage()==null?"Falha no download.":e.getMessage();}finally{end();}});return true;
        }catch(Exception e){return false;}
    }
    private void checkDownload(boolean allowMetered) throws Exception {
        check();
        if(metrics().optInt("thermal")>=2)throw new IOException("Aparelho aquecido. Aguarde e tente novamente.");
        if(!online()||(!allowMetered&&!wifi()))throw new IOException("Conexão alterada. Confirme a rede e reinicie o download.");
    }
    private void download(JSONObject f,File dest,boolean allowMetered) throws Exception{
        String url=f.getString("url");File partial=new File(dest.getPath()+".part");HttpURLConnection conn=null;
        try{
            for(int hops=0;hops<8;hops++){
                checkDownload(allowMetered);URL u=new URL(url);if(!"https".equals(u.getProtocol())||u.getUserInfo()!=null)throw new IOException("Origem inválida.");
                conn=(HttpURLConnection)u.openConnection();conn.setInstanceFollowRedirects(false);conn.setRequestProperty("Accept-Encoding","identity");conn.setRequestProperty("User-Agent","Suiri-Empresa-Android/4.4.60");conn.setConnectTimeout(20000);conn.setReadTimeout(30000);
                int code=conn.getResponseCode();if(code>=300&&code<400){String next=conn.getHeaderField("Location");conn.disconnect();conn=null;if(next==null)throw new IOException("Redirecionamento inválido.");url=new URL(u,next).toString();continue;}
                if(code!=200)throw new IOException("Servidor indisponível (HTTP "+code+").");break;
            }
            if(conn==null||conn.getResponseCode()!=200)throw new IOException("Download não disponível.");
            long expected=f.getLong("size"),count=0,last=0;MessageDigest md=MessageDigest.getInstance("SHA-256");
            try(InputStream in=new BufferedInputStream(conn.getInputStream());FileOutputStream out=new FileOutputStream(partial)){
                byte[] buffer=new byte[256*1024];int n;while((n=in.read(buffer))!=-1){if(cancelled)throw new IOException("Download cancelado.");count+=n;if(count>expected)throw new IOException("Tamanho inesperado.");if(count-last>=4*1024*1024){checkDownload(allowMetered);last=count;}md.update(buffer,0,n);out.write(buffer,0,n);progress+=n;}out.getFD().sync();
            }
            if(count!=expected||!hex(md.digest()).equals(f.getString("sha256")))throw new IOException("Integridade do download inválida.");
            if(!partial.renameTo(dest))throw new IOException("Não foi possível concluir a instalação.");
        }finally{if(conn!=null)conn.disconnect();if(partial.exists())partial.delete();}
    }
    boolean remove(String id){
        try{if(busy.get())return false;model(id);if("essential".equals(id)){if(packs!=null)packs.removePack(PACK);}
            File[] fs=folder(id).listFiles();if(fs!=null)for(File f:fs)if(!f.delete())return false;verified.clear();return true;
        }catch(Exception e){return false;}
    }
    boolean ask(String preferred,String prompt,String encoded,String req){
        try{
            if(prompt==null||prompt.trim().isEmpty()||prompt.length()>3500||encoded==null||encoded.length()>6800000)return reject("Entrada vazia ou acima do limite.");
            JSONObject d=metrics();if(!ENGINE)return reject(ENGINE_DETAIL);if(!catalogError.isEmpty())return reject(catalogError);if(d.optBoolean("paused"))return reject("IA pausada: "+d.optString("reason"));if("off".equals(preferred))return reject("IA desativada nas configurações.");
            boolean visual=!encoded.isEmpty();String id=visual?"vision":preferred;
            if(visual&&d.optBoolean("economic"))return reject("Vision pausado no modo econômico: "+d.optString("reason"));
            if(!visual){
                if(d.optBoolean("economic"))id="essential";
                else if("auto".equals(id)){id="essential";for(String candidate:new String[]{"advanced","plus"})if(downloaded(candidate)&&fits(model(candidate),d)){id=candidate;break;}}
                if("auto".equals(preferred)&&(!downloaded(id)||!fits(model(id),d))){String fallback="essential";if(!d.optBoolean("economic")&&(!downloaded(fallback)||!fits(model(fallback),d)))for(String candidate:new String[]{"plus","advanced"})if(downloaded(candidate)&&fits(model(candidate),d)){fallback=candidate;break;}id=fallback;}
            }
            final String chosen=id;JSONObject m=model(chosen);
            if(!downloaded(chosen))return reject("Modelo "+m.optString("label")+" não instalado. Abra Configurações da IA e baixe ou retome a entrega.");if(!fits(m,d))return reject("RAM livre insuficiente agora para "+m.optString("label")+". Feche outros aplicativos ou selecione um modelo menor.");if(!visual&&"vision".equals(chosen))return reject("Escolha um modelo de texto.");
            if(!begin(chosen,req,"generating"))return false;
            worker.execute(()->{try{
                check();JSONArray files=m.getJSONArray("files");for(int i=0;i<files.length();i++){JSONObject f=files.getJSONObject(i);verify(file(chosen,f),f);}
                String path=file(chosen,files.getJSONObject(0)).getAbsolutePath(),projector=visual?file(chosen,files.getJSONObject(1)).getAbsolutePath():"";
                byte[] image=visual?android.util.Base64.decode(encoded,android.util.Base64.DEFAULT):new byte[0];
                if(image.length>5000000)throw new IOException("Imagem acima do limite.");
                byte[] out=generateNative(path,projector,prompt.getBytes(StandardCharsets.UTF_8),image,Math.max(1,Math.min(4,Runtime.getRuntime().availableProcessors()/2)),visual?160:128);
                if(cancelled)throw new IOException("Geração cancelada.");result=new String(out,StandardCharsets.UTF_8);served=chosen;
            }catch(Throwable e){failure=e.getMessage()==null?"Não foi possível gerar a resposta.":e.getMessage();}finally{end();}});return true;
        }catch(Exception e){return false;}
    }
    void close(){clear();if(packs!=null&&packListener!=null)try{packs.unregisterListener(packListener);}catch(Exception ignored){}worker.shutdownNow();}
}
