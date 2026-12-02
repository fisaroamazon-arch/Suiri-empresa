package br.com.suiri.empresa;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.net.URLConnection;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;

final class AtualizacaoSuiri {
    private static final String SITE = "https://fisaroamazon-arch.github.io/Suiri-empresa/";
    private static final String APP = "br.com.suiri.empresa";
    private static final int LIMITE_APK = 50 * 1024 * 1024;

    private AtualizacaoSuiri() {}

    static File arquivo(Context context) {
        return new File(context.getCacheDir(), "suiri-atualizacao.apk");
    }

    static boolean disponivel(Context context) {
        if (!APP.equals(context.getPackageName())) return false;
        try {
            return context.getPackageManager().getPackageInfo(APP, 0).versionName.matches("[0-9]+\\.[0-9]+\\.[0-9]+");
        } catch (PackageManager.NameNotFoundException error) {
            return false;
        }
    }

    private static InputStream abrir(String caminho) throws IOException {
        URLConnection conexao = new URL(SITE + caminho).openConnection();
        if (!(conexao instanceof javax.net.ssl.HttpsURLConnection)) throw new IOException("HTTPS obrigatório");
        javax.net.ssl.HttpsURLConnection https = (javax.net.ssl.HttpsURLConnection) conexao;
        https.setInstanceFollowRedirects(false);
        https.setUseCaches(false);
        https.setRequestProperty("Cache-Control", "no-cache");
        https.setConnectTimeout(10000);
        https.setReadTimeout(15000);
        if (https.getResponseCode() != 200) {
            https.disconnect();
            throw new IOException("Publicação indisponível");
        }
        return new FilterInputStream(https.getInputStream()) {
            @Override public void close() throws IOException {
                try { super.close(); } finally { https.disconnect(); }
            }
        };
    }

    static String buscarVersao() throws Exception {
        try (InputStream entrada = abrir("suiri-config.js?atualizacao=" + System.currentTimeMillis());
                ByteArrayOutputStream texto = new ByteArrayOutputStream()) {
            copiar(entrada, texto, 65536);
            String configuracao = texto.toString(StandardCharsets.UTF_8.name()).trim();
            String inicio = "window.suiriConfig = Object.freeze(";
            if (!configuracao.startsWith(inicio) || !configuracao.endsWith(");")) throw new IOException("Versão inválida");
            String versao = new JSONObject(configuracao.substring(inicio.length(), configuracao.length() - 2))
                .getString("versaoApp");
            if (!versao.matches("[0-9]{1,6}\\.[0-9]{1,6}\\.[0-9]{1,6}")) throw new IOException("Versão inválida");
            return versao;
        }
    }

    private static void copiar(InputStream entrada, java.io.OutputStream saida, int limite) throws IOException {
        byte[] bytes = new byte[8192];
        int total = 0;
        for (int lido; (lido = entrada.read(bytes)) != -1;) {
            total += lido;
            if (total > limite) throw new IOException("Arquivo acima do limite");
            saida.write(bytes, 0, lido);
        }
    }

    static boolean maisNova(String disponivel, String instalada) {
        String[] nova = disponivel.split("\\.");
        String[] atual = instalada.split("\\.");
        for (int i = 0; i < 3; i++) {
            int diferenca = Integer.compare(Integer.parseInt(nova[i]), Integer.parseInt(atual[i]));
            if (diferenca != 0) return diferenca > 0;
        }
        return false;
    }

    static String instalada(Context context) throws PackageManager.NameNotFoundException {
        return context.getPackageManager().getPackageInfo(context.getPackageName(), 0).versionName;
    }

    static void baixar(Context context, String versao) throws Exception {
        if (!versao.matches("[0-9]{1,6}\\.[0-9]{1,6}\\.[0-9]{1,6}") || !maisNova(versao, instalada(context))) {
            throw new IOException("Versão inválida");
        }
        File caminho = arquivo(context);
        File temporario = new File(context.getCacheDir(), "suiri-atualizacao-temporaria.apk");
        try {
            try (InputStream entrada = abrir("downloads/Suiri-Empresa.apk?v=" + versao + "&verificar=" + System.currentTimeMillis());
                    FileOutputStream destino = new FileOutputStream(temporario)) {
                copiar(entrada, destino, LIMITE_APK);
            }
            PackageManager pm = context.getPackageManager();
            int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
            PackageInfo atual = pm.getPackageInfo(context.getPackageName(), flags);
            PackageInfo novo = pm.getPackageArchiveInfo(temporario.getPath(), flags);
            if (novo == null || !atual.packageName.equals(novo.packageName) || !versao.equals(novo.versionName)
                    || codigo(novo) <= codigo(atual) || !mesmaAssinatura(atual, novo)) {
                throw new IOException("O APK não corresponde à atualização oficial");
            }
            if (!temporario.renameTo(caminho)) throw new IOException("Falha ao guardar o APK");
        } finally {
            temporario.delete();
        }
    }

    private static long codigo(PackageInfo info) {
        return Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
    }

    private static boolean mesmaAssinatura(PackageInfo atual, PackageInfo novo) {
        Signature[] atualCerts = certs(atual);
        Signature[] novoCerts = certs(novo);
        return atualCerts != null && atualCerts.length > 0 && novoCerts != null
            && new HashSet<>(Arrays.asList(atualCerts)).equals(new HashSet<>(Arrays.asList(novoCerts)));
    }

    private static Signature[] certs(PackageInfo info) {
        if (Build.VERSION.SDK_INT < 28) return info.signatures;
        return info.signingInfo == null ? null : info.signingInfo.getApkContentsSigners();
    }
}
