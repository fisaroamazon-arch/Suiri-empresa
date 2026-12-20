package br.com.suiri.empresa;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.KeyguardManager;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import android.view.WindowManager;
import android.widget.Toast;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.KeyPairGenerator;
import java.security.KeyFactory;
import java.security.MessageDigest;
import java.security.PublicKey;
import java.security.SecureRandom;
import java.security.spec.X509EncodedKeySpec;
import java.security.spec.MGF1ParameterSpec;
import java.util.Arrays;
import java.text.DateFormat;
import java.util.Date;
import javax.crypto.Cipher;
import javax.crypto.spec.SecretKeySpec;
import javax.crypto.spec.OAEPParameterSpec;
import javax.crypto.spec.PSource;
import javax.crypto.spec.GCMParameterSpec;

/** One explicitly enrolled personal device account; no passwords, tokens or Auth session. */
final class OfflineAccess {
    static final int CREDENTIAL_REQUEST = 16;
    private static final String KEY = "suiri_offline_snapshot_v1";
    private static final long LIMIT = 24L * 60 * 60 * 1000;
    private static final int MAX_BYTES = 256 * 1024;
    private final Activity activity;
    private final AtomicFile cache;
    private final OfflineJournal journal;
    private String onlineUser, onlineCompany;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private long generation = 0;
    private Long pending = null;
    private AlertDialog dialog;

    OfflineAccess(Activity activity) {
        this.activity = activity;
        this.journal = new OfflineJournal(activity);
        this.cache = new AtomicFile(new File(activity.getNoBackupFilesDir(), KEY));
    }

    private KeyguardManager keyguard() { return activity.getSystemService(KeyguardManager.class); }
    private boolean secure() { return keyguard() != null && keyguard().isDeviceSecure(); }
    private int bootCount() { return Settings.Global.getInt(activity.getContentResolver(), Settings.Global.BOOT_COUNT, -1); }

    private KeyStore keys() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        return store;
    }

    private PublicKey publicKey(boolean create) throws Exception {
        KeyStore store = keys();
        if (!store.containsAlias(KEY)) {
            if (!create) throw new IllegalStateException("Missing key");
            KeyPairGenerator generator = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_RSA, "AndroidKeyStore");
            generator.initialize(new KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(2048).setDigests(KeyProperties.DIGEST_SHA256)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_RSA_OAEP)
                .setUserAuthenticationRequired(true).setUserAuthenticationValidityDurationSeconds(60).build());
            generator.generateKeyPair();
            store = keys();
        }
        // Reconstruct an unrestricted public key; writing needs no unlocked private key.
        return KeyFactory.getInstance("RSA").generatePublic(
            new X509EncodedKeySpec(store.getCertificate(KEY).getPublicKey().getEncoded()));
    }

    private static final OAEPParameterSpec OAEP = new OAEPParameterSpec("SHA-256", "MGF1",
        MGF1ParameterSpec.SHA1, PSource.PSpecified.DEFAULT);
    private byte[] scope(String user, String company) throws Exception {
        return MessageDigest.getInstance("SHA-256").digest(new JSONArray().put(user).put(company).toString()
            .getBytes(StandardCharsets.UTF_8));
    }

    private ByteBuffer file() throws Exception {
        byte[] data = cache.readFully();
        if (data.length < 32 + 256 + 12 + 17 || data.length > MAX_BYTES + 512)
            throw new IllegalStateException("Invalid cache");
        return ByteBuffer.wrap(data);
    }

    private JSONObject read() throws Exception {
        ByteBuffer buffer = file();
        byte[] scope = new byte[32], wrapped = new byte[256], iv = new byte[12];
        buffer.get(scope); buffer.get(wrapped); buffer.get(iv);
        byte[] ciphertext = new byte[buffer.remaining()]; buffer.get(ciphertext);
        Cipher unwrap = Cipher.getInstance("RSA/ECB/OAEPWithSHA-256AndMGF1Padding");
        unwrap.init(Cipher.DECRYPT_MODE, keys().getKey(KEY, null), OAEP);
        byte[] secret = unwrap.doFinal(wrapped);
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, new SecretKeySpec(secret, "AES"), new GCMParameterSpec(128, iv));
            cipher.updateAAD(scope);
            JSONObject saved = new JSONObject(new String(cipher.doFinal(ciphertext), StandardCharsets.UTF_8));
            if (!MessageDigest.isEqual(scope, scope(saved.getString("usuario"), saved.getString("empresa"))))
                throw new IllegalStateException("Unexpected scope");
            return saved;
        } finally { Arrays.fill(secret, (byte) 0); }
    }

    synchronized boolean enabled(String user, String company) {
        if (!secure() || user == null || company == null) return false;
        try {
            byte[] savedScope = new byte[32];
            file().get(savedScope);
            return keys().containsAlias(KEY) && MessageDigest.isEqual(savedScope, scope(user, company));
        } catch (Exception error) { return false; }
    }

    synchronized void retainOnly(String user, String company) {
        if (cache.getBaseFile().exists() && !enabled(user, company)) clear();
        onlineUser=user; onlineCompany=company;
    }

    private boolean currentOnline(String user,String company) {
        return user != null && company != null && user.equals(onlineUser) && company.equals(onlineCompany);
    }
    synchronized String pendingEvents(String user,String company) {
        if(!currentOnline(user,company))return null;
        try{return journal.pending(user,company).toString();}catch(Exception error){return null;}
    }
    synchronized boolean acknowledgeEvent(String user,String company,String id) {
        if(!currentOnline(user,company))return false;
        try{return journal.ack(user,company,id);}catch(Exception error){return false;}
    }

    /** Called only after current online Auth, active company and personal data were confirmed. */
    synchronized boolean save(String json, boolean enroll) {
        if (!secure() || json == null || json.length() > MAX_BYTES) return false;
        FileOutputStream stream = null;
        try {
            JSONObject snapshot = new JSONObject(json);
            String user = snapshot.getString("usuario"), company = snapshot.getString("empresa");
            if (user.isEmpty() || company.isEmpty() || snapshot.getJSONArray("missoes").length() > 180
                || (!enroll && !enabled(user, company))) return false;
            // Never replace the working snapshot before the owner has uploaded its pending actions.
            if (journal.pending(user,company).length()>0 || (snapshot.optBoolean("habilitado") && !currentOnline(user,company))) return false;
            snapshot.put("lote", java.util.UUID.randomUUID().toString());
            // Save time is assigned locally only on successful online verification, never on offline open.
            snapshot.put("salvo", System.currentTimeMillis());
            snapshot.put("decorrido", SystemClock.elapsedRealtime());
            snapshot.put("boot", bootCount());
            byte[] plain = snapshot.toString().getBytes(StandardCharsets.UTF_8);
            if (plain.length > MAX_BYTES) return false;
            if (enroll) { clear(); onlineUser=user; onlineCompany=company; } // renew only the snapshot key, never journal
            PublicKey publicKey = publicKey(enroll);
            byte[] scope = scope(user, company);
            byte[] secret = new byte[32];
            new SecureRandom().nextBytes(secret);
            byte[] wrapped, iv, ciphertext;
            try {
                Cipher wrap = Cipher.getInstance("RSA/ECB/OAEPWithSHA-256AndMGF1Padding");
                wrap.init(Cipher.ENCRYPT_MODE, publicKey, OAEP);
                wrapped = wrap.doFinal(secret);
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(secret, "AES"));
                cipher.updateAAD(scope);
                iv = cipher.getIV(); ciphertext = cipher.doFinal(plain);
            } finally { Arrays.fill(secret, (byte) 0); }
            if (iv.length != 12 || wrapped.length != 256) return false;
            stream = cache.startWrite();
            stream.write(scope); stream.write(wrapped); stream.write(iv); stream.write(ciphertext);
            cache.finishWrite(stream); stream = null;
            try { journal.compact(user,company,snapshot.getString("lote")); } catch(Exception ignored) { /* keep prior events */ }
            close();
            return true;
        } catch (Exception error) {
            if (stream != null) cache.failWrite(stream);
            return false;
        }
    }

    private long remaining(JSONObject saved) throws Exception {
        long age = System.currentTimeMillis() - saved.getLong("salvo");
        if (age < 0 || age >= LIMIT) return 0;
        int currentBoot = bootCount(), savedBoot = saved.getInt("boot");
        if (currentBoot >= 0 && currentBoot == savedBoot) {
            long elapsed = SystemClock.elapsedRealtime() - saved.getLong("decorrido");
            if (elapsed < 0 || elapsed >= LIMIT) return 0;
            age = Math.max(age, elapsed);
        }
        return LIMIT - age;
    }

    synchronized void clear() {
        onlineUser=null; onlineCompany=null;
        close();
        cache.delete();
        try {
            KeyStore store = KeyStore.getInstance("AndroidKeyStore");
            store.load(null); store.deleteEntry(KEY);
        } catch (Exception ignored) { /* encrypted file was removed */ }
    }

    void hideVisible() {
        if (dialog != null) dialog.dismiss();
    }

    synchronized void close() {
        generation++;
        // Keep pending until the old system credential prompt returns, so it cannot
        // authorize a different request after an account switch.
        activity.runOnUiThread(() -> {
            if (dialog != null) { dialog.dismiss(); dialog = null; }
        });
    }

    synchronized void open() {
        if (pending != null || dialog != null) return;
        if (!secure()) { message("Configure um bloqueio de tela seguro no Android."); return; }
        try {
            file(); // Only check that a cache exists; decryption requires the device credential.
            Intent intent = keyguard().createConfirmDeviceCredentialIntent("Acesso offline · Suíri Empresa",
                "Confirme o bloqueio deste aparelho pessoal para abrir sua última cópia.");
            if (intent == null) { message("Não foi possível confirmar o bloqueio do aparelho."); return; }
            pending = generation;
            activity.startActivityForResult(intent, CREDENTIAL_REQUEST);
        } catch (Exception error) { pending = null; message("Não há cópia offline disponível. Prepare o acesso nas configurações com internet."); }
    }

    synchronized void credentialResult(int result) {
        Long requested = pending; pending = null;
        if (requested == null || requested != generation || result != Activity.RESULT_OK || !secure()) return;
        try {
            JSONObject saved = read();
            long valid = remaining(saved);
            if (valid <= 0) { message("A cópia offline expirou. Conecte-se para atualizar."); return; }
            // The plaintext stays in the native dialog, not in JavaScript or localStorage.
            show(saved, valid);
        } catch (Exception error) { message("Não foi possível abrir a cópia protegida. Entre com internet."); }
    }

    private void message(String text) { Toast.makeText(activity, text, Toast.LENGTH_LONG).show(); }

    private void show(JSONObject saved, long valid) throws Exception {
        if(saved.optBoolean("habilitado") && saved.has("lote")){
            showWork(saved,valid);return;
        }
        StringBuilder body = new StringBuilder();
        body.append(saved.getString("nome")).append(" · ").append(saved.getString("nomeEmpresa")).append("\n");
        body.append("Última atualização: ").append(DateFormat.getDateTimeInstance().format(new Date(saved.getLong("salvo"))));
        body.append("\n\nConsulta offline • dados da última conexão. Alterações e sincronização exigem a sessão online nesta versão.\n");
        if (saved.has("ponto")) body.append("\nLivro ponto: ").append(saved.getString("ponto")).append("\n");
        JSONArray missoes = saved.getJSONArray("missoes");
        body.append("\nMinhas missões (").append(missoes.length()).append(")\n");
        if (missoes.length() == 0) body.append("Nenhuma missão pessoal na última consulta.\n");
        for (int i = 0; i < missoes.length(); i++) {
            JSONObject m = missoes.getJSONObject(i);
            body.append("\n").append(m.getString("titulo")).append(" · ").append(m.getString("status")).append("\n");
            JSONArray itens = m.getJSONArray("itens");
            for (int j = 0; j < itens.length(); j++) {
                JSONObject item = itens.getJSONObject(j);
                body.append(item.optBoolean("concluido") ? "✓ " : "○ ").append(item.getString("texto")).append("\n");
            }
        }
        if (saved.optBoolean("limitado")) body.append("\nCópia limitada por quantidade e tamanho. Consulte online para a lista completa.\n");
        final AlertDialog opened = new AlertDialog.Builder(activity)
            .setTitle("Suíri · Acesso offline")
            .setMessage(body.toString()).setPositiveButton("Fechar", null).create();
        dialog = opened;
        Runnable expire = () -> { if (dialog == opened) opened.dismiss(); };
        opened.setOnDismissListener(unused -> {
            handler.removeCallbacks(expire);
            if (dialog == opened) dialog = null;
        });
        opened.show();
        if (opened.getWindow() != null) opened.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        handler.postDelayed(expire, valid);
    }
    private void showWork(JSONObject saved,long valid)throws Exception{
        final long openedGeneration=generation;
        final AlertDialog[] ref=new AlertDialog[1];
        OfflineWork work=new OfflineWork(activity,saved,journal,()->{
            synchronized(OfflineAccess.this){
                try{return dialog!=null&&dialog==ref[0]&&generation==openedGeneration&&secure()&&remaining(saved)>0;}
                catch(Exception error){return false;}
            }
        });
        final AlertDialog opened=new AlertDialog.Builder(activity).setTitle("Suíri · Trabalho offline")
            .setView(work.view()).setPositiveButton("Fechar",null).create();
        ref[0]=opened;dialog=opened;
        Runnable expire=()->{if(dialog==opened)opened.dismiss();};
        opened.setOnDismissListener(unused->{handler.removeCallbacks(expire);if(dialog==opened)dialog=null;work.cancelarGps();});
        opened.show();
        if(opened.getWindow()!=null)opened.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        handler.postDelayed(expire,valid);
    }

}
