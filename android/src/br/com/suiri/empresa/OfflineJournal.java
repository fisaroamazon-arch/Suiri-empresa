package br.com.suiri.empresa;

import android.content.Context;
import android.provider.Settings;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.File;
import java.io.FileOutputStream;
import java.io.FileNotFoundException;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Independent encrypted event journal. Discarding a snapshot never discards pending events. */
final class OfflineJournal {
    private static final int MAX_EVENTS = 1500, MAX_BYTES = 2 * 1024 * 1024;
    private final Context context;
    OfflineJournal(Context context) { this.context = context; }
    private String scope(String user, String company) throws Exception {
        byte[] hash = MessageDigest.getInstance("SHA-256").digest(new JSONArray().put(user).put(company)
            .toString().getBytes(StandardCharsets.UTF_8));
        StringBuilder hex = new StringBuilder();
        for (byte b : hash) hex.append(String.format(java.util.Locale.ROOT,"%02x",b & 255));
        return "suiri_journal_v1_" + hex;
    }
    private AtomicFile file(String scope) { return new AtomicFile(new File(context.getNoBackupFilesDir(),scope)); }
    private SecretKey key(String scope, boolean create) throws Exception {
        KeyStore store=KeyStore.getInstance("AndroidKeyStore"); store.load(null);
        if (store.containsAlias(scope)) return (SecretKey)store.getKey(scope,null);
        if (!create) throw new IllegalStateException("Missing journal key");
        KeyGenerator g=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(scope,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setRandomizedEncryptionRequired(true).build());
        return g.generateKey();
    }
    private JSONArray read(String scope) throws Exception {
        AtomicFile f=file(scope); byte[] data;
        try { data=f.readFully(); }
        catch (FileNotFoundException unavailable) {
            File base=f.getBaseFile();
            if (base.exists() || new File(base.getPath()+".bak").exists() || new File(base.getPath()+".new").exists()) throw unavailable;
            return new JSONArray();
        }
        if (data.length<29 || data.length>MAX_BYTES+32) throw new IllegalStateException("Invalid journal");
        byte[] iv=java.util.Arrays.copyOfRange(data,0,12);
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE,key(scope,false),new GCMParameterSpec(128,iv));
        c.updateAAD(scope.getBytes(StandardCharsets.UTF_8));
        JSONArray result=new JSONArray(new String(c.doFinal(data,12,data.length-12),StandardCharsets.UTF_8));
        if(result.length()>MAX_EVENTS) throw new IllegalStateException("Invalid journal length");
        return result;
    }
    private void write(String scope, JSONArray events) throws Exception {
        byte[] plain=events.toString().getBytes(StandardCharsets.UTF_8);
        if (events.length()>MAX_EVENTS || plain.length>MAX_BYTES) throw new IllegalStateException("Journal full");
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE,key(scope,true)); c.updateAAD(scope.getBytes(StandardCharsets.UTF_8));
        byte[] iv=c.getIV(), encrypted=c.doFinal(plain);
        if(iv.length!=12) throw new IllegalStateException("Invalid IV");
        AtomicFile f=file(scope); FileOutputStream out=f.startWrite();
        try { out.write(iv); out.write(encrypted); f.finishWrite(out); }
        catch(Exception error){ f.failWrite(out); throw error; }
    }
    synchronized JSONObject append(JSONObject snapshot, String type, JSONObject mission, JSONObject item, long ocorrido, long elapsedAt, JSONObject gps) throws Exception {
        String user=snapshot.getString("usuario"), company=snapshot.getString("empresa"), lot=snapshot.getString("lote");
        String key=scope(user,company); JSONArray rows=read(key); int seq=0;
        for(int i=0;i<rows.length();i++){
            JSONObject event=rows.getJSONObject(i).getJSONObject("evento");
            if(lot.equals(event.getString("lote"))) seq=Math.max(seq,event.getInt("ordem"));
        }
        if(seq>=500) throw new IllegalStateException("Limite de ações desta cópia");
        int boot=Settings.Global.getInt(context.getContentResolver(),Settings.Global.BOOT_COUNT,-1);
        boolean sameBoot=boot>=0 && boot==snapshot.getInt("boot");
        long now=ocorrido, elapsed=elapsedAt-snapshot.getLong("decorrido");
        if(!sameBoot) elapsed=Math.max(0,now-snapshot.getLong("salvo"));
        JSONObject e=new JSONObject().put("id",UUID.randomUUID().toString()).put("lote",lot)
            .put("ordem",seq+1).put("tipo",type).put("tarefa",mission==null?"":mission.getString("id"))
            .put("item",item==null?"":item.getString("id")).put("execucao",mission==null?"":mission.optString("execucao",""))
            .put("descricao",mission==null?"Livro ponto":mission.getString("titulo"))
            .put("estado_base",mission==null?snapshot.optString("ponto_estado",""):mission.optString("status_code",""))
            .put("ocorrido_ms",now).put("captura_ms",snapshot.getLong("salvo")).put("decorrido_ms",Math.max(0,elapsed))
            .put("boot_igual",sameBoot);
        if(mission!=null && mission.optString("ref_missao").matches("[a-f0-9]{64}"))e.put("ref_missao",mission.getString("ref_missao"));
        if(gps!=null)e.put("gps",gps);
        rows.put(new JSONObject().put("evento",e).put("enviado",false));
        write(key,rows); // durable before displaying provisional success
        return e;
    }
    synchronized JSONArray forLot(JSONObject snapshot) throws Exception {
        JSONArray events=read(scope(snapshot.getString("usuario"),snapshot.getString("empresa"))), result=new JSONArray();
        for(int i=0;i<events.length();i++){
            JSONObject row=events.getJSONObject(i);
            if(snapshot.getString("lote").equals(row.getJSONObject("evento").getString("lote"))) result.put(row);
        }
        return result;
    }
    synchronized JSONArray pending(String user,String company) throws Exception {
        JSONArray events=read(scope(user,company)), result=new JSONArray();
        for(int i=0;i<events.length() && result.length()<50;i++){
            JSONObject row=events.getJSONObject(i);
            if(!row.getBoolean("enviado")) result.put(row.getJSONObject("evento"));
        }
        return result;
    }
    synchronized boolean ack(String user,String company,String id) throws Exception {
        String key=scope(user,company); JSONArray events=read(key);
        for(int i=0;i<events.length();i++){
            JSONObject row=events.getJSONObject(i);
            if(id.equals(row.getJSONObject("evento").getString("id"))){
                if(!row.getBoolean("enviado")){row.put("enviado",true);row.getJSONObject("evento").remove("gps");write(key,events);}
                return true;
            }
        }
        return false;
    }
    synchronized void compact(String user,String company,String lot) throws Exception {
        String key=scope(user,company); JSONArray events=read(key), keep=new JSONArray();
        for(int i=0;i<events.length();i++){
            JSONObject row=events.getJSONObject(i);
            if(!row.getBoolean("enviado") || lot.equals(row.getJSONObject("evento").getString("lote"))) keep.put(row);
        }
        if(keep.length()!=events.length())write(key,keep);
    }
}
