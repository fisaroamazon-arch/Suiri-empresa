package br.com.suiri.empresa;

import android.Manifest;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.BitmapFactory;
import android.graphics.Insets;
import android.location.LocationManager;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.service.notification.StatusBarNotification;
import android.util.Base64;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.InputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.URLConnection;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;

public final class MainActivity extends Activity {
    private static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final String LEGACY_CHANNEL = "suiri_alertas_detalhados";
    private static final String SOUND_CHANNEL = "suiri_avisos_som_proprio";
    static final String ALERT_ACTION = "br.com.suiri.ABRIR_ALERTAS";
    private static final int CAMERA_REQUEST = 11;
    private static final int LOCATION_REQUEST = 12;
    private static final int NOTIFICATION_REQUEST = 13;
    private static final int FILE_PICKER_REQUEST = 14;
    private static final int SAVE_FILE_REQUEST = 15;

    private WebView web;
    private OfflineAccess offlineAccess;
    private LocalAi liquid;
    private VoiceAssistant voice;
    private FrameLayout root;
    private PermissionRequest cameraRequest;
    private GeolocationPermissions.Callback locationCallback;
    private String permissionCall;
    private int permissionCode;
    private ValueCallback<Uri[]> picker;
    private String saveRequest;
    private byte[] pendingFile;
    private boolean openAlerts;
    private boolean ready;
    private NotificationManager notifications;
    private String alertChannel;
    private Bitmap alertIcon;
    private boolean atualizandoApp;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        offlineAccess = new OfflineAccess(this);
        liquid = new LocalAi(this);
        voice = new VoiceAssistant(this);
        notifications = getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel legacy = notifications.getNotificationChannel(LEGACY_CHANNEL);
            alertChannel = legacy == null || getPreferences(MODE_PRIVATE).getBoolean("usar_som_suiri", false)
                ? SOUND_CHANNEL : LEGACY_CHANNEL;
            if (SOUND_CHANNEL.equals(alertChannel)) createSoundChannel(legacy);
            PushSession.channel(this, alertChannel);
        }
        alertIcon = BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher_foreground);

        root = new FrameLayout(this);
        web = new WebView(this);
        android.widget.LinearLayout layout = new android.widget.LinearLayout(this);
        layout.setOrientation(android.widget.LinearLayout.VERTICAL);
        layout.addView(web, new android.widget.LinearLayout.LayoutParams(-1, 0, 1));
        layout.addView(new Atalhos(this, web));
        root.addView(layout, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets segura = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                Insets teclado = insets.getInsets(WindowInsets.Type.ime());
                view.setPadding(segura.left, segura.top, segura.right, Math.max(segura.bottom, teclado.bottom));
                return insets;
            });
        }

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setGeolocationEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(false);
        web.setWebChromeClient(new Chrome());
        web.setWebViewClient(new LocalAssets());
        web.addJavascriptInterface(new NativeBridge(), "SuiriAndroidNative");
        setPalette(false);
        openAlerts = ALERT_ACTION.equals(getIntent().getAction());
        web.loadUrl(ORIGIN + "/index.html");
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (ALERT_ACTION.equals(intent.getAction())) {
            openAlerts = true;
            dispatchOpenAlerts();
        }
    }

    @Override protected void onResume() {
        super.onResume();
        PushSession.observe(this);
        if (ready) web.evaluateJavascript("window.dispatchEvent(new Event('suiri-android-permissoes'))", null);
    }

    @Override protected void onStop() {
        if (liquid != null) liquid.clear();
        if (voice != null) voice.stop();
        PushSession.detach(this);
        super.onStop();
        if (offlineAccess != null) offlineAccess.hideVisible();
    }

    void pushChanged() {
        runOnUiThread(() -> {
            if (ready && !isFinishing() && !isDestroyed()) {
                web.evaluateJavascript("window.dispatchEvent(new Event('suiri-push-token'))", null);
            }
        });
    }

    private void dispatchOpenAlerts() {
        if (!ready || !openAlerts) return;
        openAlerts = false;
        web.evaluateJavascript("window.dispatchEvent(new Event('suiri-android-notificacoes'))", null);
    }

    private void setPalette(boolean dark) {
        int background = Color.parseColor(dark ? "#101827" : "#EDF4F6");
        root.setBackgroundColor(background);
        web.setBackgroundColor(background);
        if (Build.VERSION.SDK_INT < 35) {
            getWindow().setStatusBarColor(background);
            getWindow().setNavigationBarColor(background);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                int flags = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                controller.setSystemBarsAppearance(dark ? 0 : flags, flags);
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(dark ? 0
                : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        }
    }

    @Override public void onBackPressed() {
        web.evaluateJavascript("window.suiriTratarVoltarAndroid?.() === true", handled -> {
            if (!"true".equals(handled)) finish();
        });
    }

    private boolean has(String permission) {
        return checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    private void createSoundChannel(NotificationChannel legacy) {
        if (notifications.getNotificationChannel(SOUND_CHANNEL) != null) return;
        int importance = legacy == null ? NotificationManager.IMPORTANCE_HIGH : legacy.getImportance();
        NotificationChannel channel = new NotificationChannel(SOUND_CHANNEL, "Avisos do Suíri · Som próprio", importance);
        channel.setDescription("Mensagens da equipe e avisos operacionais");
        channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        channel.setSound(NotificationSoundProvider.soundUri(this), new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        if (legacy != null && legacy.getVibrationPattern() != null) channel.setVibrationPattern(legacy.getVibrationPattern());
        channel.enableVibration(legacy == null || legacy.shouldVibrate());
        notifications.createNotificationChannel(channel);
    }

    private String notificationSoundState() {
        if (Build.VERSION.SDK_INT < 26) return "suiri";
        NotificationChannel channel = notifications.getNotificationChannel(alertChannel);
        if (channel == null || channel.getImportance() < NotificationManager.IMPORTANCE_DEFAULT
            || channel.getSound() == null) return "silenciado";
        Uri sound = channel.getSound();
        if (NotificationSoundProvider.soundUri(this).equals(sound)) return "suiri";
        if (RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION).equals(sound)) return "sistema";
        return "personalizado";
    }

    private boolean allowedNotifications() {
        if (!notifications.areNotificationsEnabled()
            || (Build.VERSION.SDK_INT >= 33 && !has(Manifest.permission.POST_NOTIFICATIONS))) return false;
        if (Build.VERSION.SDK_INT < 26) return true;
        NotificationChannel channel = notifications.getNotificationChannel(alertChannel);
        return channel != null && channel.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    private boolean locationEnabled() {
        LocationManager manager = getSystemService(LocationManager.class);
        if (manager == null) return false;
        if (Build.VERSION.SDK_INT >= 28) return manager.isLocationEnabled();
        return manager.isProviderEnabled(LocationManager.GPS_PROVIDER)
            || manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
    }

    private boolean permissionDialogBusy() {
        return permissionCall != null || cameraRequest != null || locationCallback != null;
    }

    private void requestDevicePermission(String id, String kind) {
        if (permissionDialogBusy()) {
            reply(id, false);
            return;
        }

        String[] permissions;
        int code;
        switch (kind) {
            case "notificacoes":
                if (Build.VERSION.SDK_INT < 33 || has(Manifest.permission.POST_NOTIFICATIONS)) {
                    reply(id, allowedNotifications());
                    return;
                }
                permissions = new String[] {Manifest.permission.POST_NOTIFICATIONS};
                code = NOTIFICATION_REQUEST;
                break;
            case "localizacao":
                if (has(Manifest.permission.ACCESS_FINE_LOCATION)) {
                    reply(id, true);
                    return;
                }
                permissions = new String[] {Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION};
                code = LOCATION_REQUEST;
                break;
            case "camera":
                if (has(Manifest.permission.CAMERA)) {
                    reply(id, true);
                    return;
                }
                permissions = new String[] {Manifest.permission.CAMERA};
                code = CAMERA_REQUEST;
                break;
            default:
                reply(id, false);
                return;
        }
        permissionCall = id;
        permissionCode = code;
        requestPermissions(permissions, code);
    }

    private Intent appSettings() {
        return new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getPackageName(), null));
    }

    private void openDeviceSettings(String kind) {
        Intent intent = appSettings();
        if ("notificacoes".equals(kind) && Build.VERSION.SDK_INT >= 26) {
            if (notifications.areNotificationsEnabled()) {
                intent = new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_CHANNEL_ID, alertChannel);
            } else {
                intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
            }
            intent.putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
        } else if ("localizacao".equals(kind) && !locationEnabled()) {
            intent = new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS);
        }
        try {
            startActivity(intent);
        } catch (ActivityNotFoundException error) {
            try {
                startActivity(appSettings());
            } catch (ActivityNotFoundException unavailable) {
                Toast.makeText(this, "Ajustes do Android indisponíveis.", Toast.LENGTH_SHORT).show();
            }
        }
    }

    private boolean isLocal(Uri uri) {
        return "https".equals(uri.getScheme()) && "appassets.androidplatform.net".equals(uri.getHost())
            && uri.getUserInfo() == null && (uri.getPort() == -1 || uri.getPort() == 443);
    }

    private void openExternal(String url) {
        Uri uri = Uri.parse(url);
        if (!"https".equals(uri.getScheme()) || uri.getHost() == null) return;
        if ("suiri.com.br".equals(uri.getAuthority()) &&
            ("/privacidade/empresa/".equals(uri.getPath()) || "/excluir-conta/empresa/".equals(uri.getPath()))) {
            abrirDocumento(uri);
            return;
        }
        new android.app.AlertDialog.Builder(this).setTitle("Abrir em outro aplicativo?")
            .setMessage("Você vai sair do Suíri para abrir " + uri.getHost() + ".")
            .setNegativeButton("Cancelar", null).setPositiveButton("Continuar", (d, i) -> abrirFora(uri)).show();
    }

    private void abrirDocumento(Uri uri) {
        // WebView sem acesso à ponte do aplicativo, às permissões ou aos arquivos.
        WebView pagina = new WebView(this);
        pagina.getSettings().setAllowFileAccess(false);
        pagina.getSettings().setAllowContentAccess(false);
        pagina.getSettings().setJavaScriptEnabled(false);
        pagina.getSettings().setGeolocationEnabled(false);
        pagina.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri destino = req.getUrl();
                if (req.isForMainFrame() && req.hasGesture() && "https".equals(destino.getScheme()))
                    abrirFora(destino);
                return true;
            }
        });
        android.app.AlertDialog dialog = new android.app.AlertDialog.Builder(this)
            .setTitle(uri.getPath().startsWith("/privacidade") ? "Privacidade" : "Exclusão de conta")
            .setView(pagina).setNegativeButton("Fechar", null)
            .setPositiveButton("Abrir no navegador", (d,i) -> abrirFora(uri)).create();
        dialog.setOnDismissListener(d -> {
            pagina.stopLoading();
            if (pagina.getParent() instanceof android.view.ViewGroup)
                ((android.view.ViewGroup)pagina.getParent()).removeView(pagina);
            pagina.destroy();
        });
        dialog.show();
        dialog.getWindow().setLayout(-1,-1);
        pagina.loadUrl(uri.toString());
    }

    private void abrirFora(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException error) {
            Toast.makeText(this, "Nenhum navegador disponível.", Toast.LENGTH_SHORT).show();
        }
    }

    private final class LocalAssets extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (!isLocal(uri)) return null;
            String path = uri.getPath();
            if (path == null || "/".equals(path)) path = "/index.html";
            if (!"GET".equals(request.getMethod()) || path.contains("\\")
                || Arrays.asList(path.split("/")).contains("..")) {
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", new HashMap<>(), null);
            }
            try {
                InputStream data = getAssets().open("public" + path);
                String type = URLConnection.guessContentTypeFromName(path);
                if (path.endsWith(".js")) type = "application/javascript";
                if (path.endsWith(".css")) type = "text/css";
                if (path.endsWith(".json")) type = "application/json";
                if (path.endsWith(".woff2")) type = "font/woff2";
                Map<String, String> headers = new HashMap<>();
                headers.put("Cache-Control", "no-store");
                headers.put("X-Content-Type-Options", "nosniff");
                if (path.endsWith(".html")) {
                    headers.put("Content-Security-Policy", "frame-src 'none'; object-src 'none'; base-uri 'self'");
                }
                return new WebResourceResponse(type == null ? "application/octet-stream" : type,
                    "UTF-8", 200, "OK", headers, data);
            } catch (IOException error) {
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", new HashMap<>(), null);
            }
        }

        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (isLocal(request.getUrl())) return false;
            if (request.isForMainFrame()) openExternal(request.getUrl().toString());
            return true;
        }
    }

    private final class Chrome extends WebChromeClient {
        @Override public void onPermissionRequest(PermissionRequest request) {
            if (!isLocal(request.getOrigin()) || permissionDialogBusy()
                || !Arrays.equals(request.getResources(), new String[] {PermissionRequest.RESOURCE_VIDEO_CAPTURE})) {
                request.deny();
                return;
            }
            if (has(Manifest.permission.CAMERA)) request.grant(request.getResources());
            else {
                cameraRequest = request;
                requestPermissions(new String[] {Manifest.permission.CAMERA}, CAMERA_REQUEST);
            }
        }

        @Override public void onPermissionRequestCanceled(PermissionRequest request) {
            if (cameraRequest == request) cameraRequest = null;
        }

        @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
            if (!isLocal(Uri.parse(origin)) || permissionDialogBusy()) {
                callback.invoke(origin, false, false);
                return;
            }
            if (has(Manifest.permission.ACCESS_FINE_LOCATION)) {
                callback.invoke(origin, true, false);
                return;
            }
            locationCallback = (requested, allowed, retain) -> callback.invoke(origin, allowed, false);
            requestPermissions(new String[] {Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION},
                LOCATION_REQUEST);
        }

        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (picker != null) picker.onReceiveValue(null);
            picker = callback;
            try {
                startActivityForResult(params.createIntent(), FILE_PICKER_REQUEST);
            } catch (ActivityNotFoundException error) {
                picker = null;
                callback.onReceiveValue(null);
            }
            return true;
        }
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if(code==VoiceAssistant.MIC_REQUEST){if(voice!=null)voice.permissionResult(has(Manifest.permission.RECORD_AUDIO));return;}
        if (permissionCall != null && code == permissionCode) {
            String id = permissionCall;
            permissionCall = null;
            boolean allowed = code == NOTIFICATION_REQUEST ? allowedNotifications()
                : has(code == LOCATION_REQUEST ? Manifest.permission.ACCESS_FINE_LOCATION : Manifest.permission.CAMERA);
            reply(id, allowed);
            if (ready) web.evaluateJavascript("window.dispatchEvent(new Event('suiri-android-permissoes'))", null);
        } else if (code == CAMERA_REQUEST && cameraRequest != null) {
            if (has(Manifest.permission.CAMERA)) cameraRequest.grant(cameraRequest.getResources());
            else cameraRequest.deny();
            cameraRequest = null;
        } else if (code == LOCATION_REQUEST && locationCallback != null) {
            locationCallback.invoke(ORIGIN, has(Manifest.permission.ACCESS_FINE_LOCATION), false);
            locationCallback = null;
        }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code == OfflineAccess.CREDENTIAL_REQUEST) {
            offlineAccess.credentialResult(result);
        } else if (code == FILE_PICKER_REQUEST && picker != null) {
            picker.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
            picker = null;
        } else if (code == SAVE_FILE_REQUEST && saveRequest != null) {
            String id = saveRequest;
            byte[] bytes = pendingFile;
            saveRequest = null;
            pendingFile = null;
            Uri destination = result == RESULT_OK && data != null ? data.getData() : null;
            if (destination == null) reply(id, false);
            else new Thread(() -> {
                boolean saved = writeFile(destination, bytes);
                runOnUiThread(() -> reply(id, saved));
            }).start();
        }
    }

    private void reply(String id, boolean result) {
        web.evaluateJavascript("window.suiriResultadoNativo?.(" + JSONObject.quote(id) + "," + result + ")", null);
    }

    private void resultadoAtualizacao(String id, String resultado, String instalada, String disponivel) {
        JSONObject resposta = new JSONObject();
        try {
            resposta.put("estado", resultado);
            resposta.put("instalada", instalada);
            resposta.put("disponivel", disponivel);
        } catch (JSONException erro) {
            reply(id, false);
            return;
        }
        web.evaluateJavascript("window.suiriResultadoNativo?.(" + JSONObject.quote(id) + "," + resposta + ")", null);
    }

    private void consultarAtualizacao(String id, boolean instalar) {
        if (!AtualizacaoSuiri.disponivel(this) || atualizandoApp) {
            reply(id, false);
            return;
        }
        atualizandoApp = true;
        new Thread(() -> {
            try {
                String atual = AtualizacaoSuiri.instalada(this);
                String nova = AtualizacaoSuiri.buscarVersao();
                boolean disponivel = AtualizacaoSuiri.maisNova(nova, atual);
                if (!instalar || !disponivel) {
                    runOnUiThread(() -> {
                        atualizandoApp = false;
                        resultadoAtualizacao(id, disponivel ? "disponivel" : "atual", atual, nova);
                    });
                    return;
                }
                if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
                    runOnUiThread(() -> {
                        atualizandoApp = false;
                        try {
                            startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                Uri.parse("package:" + getPackageName())));
                            resultadoAtualizacao(id, "permissao", atual, nova);
                        } catch (RuntimeException erro) {
                            reply(id, false);
                        }
                    });
                    return;
                }
                AtualizacaoSuiri.baixar(this, nova);
                runOnUiThread(() -> {
                    atualizandoApp = false;
                    if (isFinishing() || isDestroyed()) return;
                    try {
                        Intent instalador = new Intent(Intent.ACTION_VIEW)
                            .setDataAndType(AtualizacaoProvider.uri(this), AtualizacaoProvider.MIME)
                            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        startActivity(instalador);
                        resultadoAtualizacao(id, "instalador", atual, nova);
                    } catch (RuntimeException erro) {
                        reply(id, false);
                    }
                });
            } catch (Exception erro) {
                runOnUiThread(() -> {
                    atualizandoApp = false;
                    if (!isFinishing() && !isDestroyed()) reply(id, false);
                });
            }
        }, "SuiriAtualizacao").start();
    }

    private void registerPush(String id, String identity) {
        if (identity == null || identity.length() > 120 || !allowedNotifications()) {
            reply(id, false);
            return;
        }
        try {
            Class<?> firebase = Class.forName("br.com.suiri.empresa.FirebasePush");
            JSONObject registration = PushSession.bind(this, identity);
            String session = registration.getString("sessao");
            ValueCallback<String> callback = token -> runOnUiThread(() -> {
                if (token == null || !PushSession.matches(this, session)) {
                    reply(id, false);
                    return;
                }
                try {
                    registration.put("token", token);
                    web.evaluateJavascript("window.suiriResultadoNativo?.(" + JSONObject.quote(id) + ","
                        + registration.toString() + ")", null);
                } catch (JSONException error) {
                    reply(id, false);
                }
            });
            firebase.getMethod("token", android.content.Context.class, ValueCallback.class).invoke(null, this, callback);
        } catch (ReflectiveOperationException | JSONException unavailable) {
            reply(id, false);
        }
    }

    private boolean displayNotifications(String events) {
        if (!allowedNotifications()) return false;
        try {
            JSONArray list = new JSONArray(events);
            for (int i = 0; i < list.length(); i++) {
                JSONObject item = list.getJSONObject(i);
                String id = item.getString("id");
                String title = item.optString("titulo", "Aviso do Suíri");
                String body = item.optString("detalhe", "");
                String category = item.optString("categoria", "");
                long when = item.optLong("instante", 0L);
                Intent intent = new Intent(this, MainActivity.class).setAction(ALERT_ACTION);
                PendingIntent pending = PendingIntent.getActivity(this, 0, intent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
                Notification.Builder builder;
                Notification.Builder publicBuilder;
                if (Build.VERSION.SDK_INT >= 26) {
                    builder = new Notification.Builder(this, alertChannel);
                    publicBuilder = new Notification.Builder(this, alertChannel);
                } else {
                    publicBuilder = new Notification.Builder(this);
                    builder = new Notification.Builder(this)
                        .setPriority(Notification.PRIORITY_HIGH)
                        .setDefaults(Notification.DEFAULT_VIBRATE)
                        .setSound(NotificationSoundProvider.soundUri(this));
                }
                Notification publicNotice = publicBuilder.setSmallIcon(R.drawable.ic_alert)
                    .setContentTitle("Novo aviso do Suíri")
                    .setContentText("Abra o app para ver os detalhes.")
                    .setShowWhen(false).build();
                if (!category.isEmpty()) builder.setSubText(category);
                if (when > 0L) builder.setWhen(when);
                Notification notification = builder
                    .setSmallIcon(R.drawable.ic_alert)
                    .setLargeIcon(alertIcon)
                    .setColor(getColor(R.color.suiri_alert_accent))
                    .setContentTitle(title)
                    .setContentText(body)
                    .setStyle(new Notification.BigTextStyle().bigText(body))
                    .setContentIntent(pending)
                    .setAutoCancel(true).setOnlyAlertOnce(true)
                    .setShowWhen(when > 0L)
                    .setVisibility(Notification.VISIBILITY_PRIVATE)
                    .setPublicVersion(publicNotice)
                    .build();
                PushSession.local(this, item.optString("identidade"), item.optString("chave", id), notification);
            }
            return list.length() > 0;
        } catch (JSONException | SecurityException error) {
            android.util.Log.w("Suiri", "Falha ao exibir um aviso", error);
            return false;
        }
    }

    private boolean writeFile(Uri uri, byte[] bytes) {
        try (OutputStream output = getContentResolver().openOutputStream(uri)) {
            if (output == null) return false;
            output.write(bytes);
            return true;
        } catch (IOException | SecurityException error) {
            android.util.Log.w("Suiri", "Falha ao salvar arquivo", error);
            return false;
        }
    }

    private void pickSaveDestination(String id, byte[] bytes, String name, String mime) {
        if (saveRequest != null) {
            reply(id, false);
            return;
        }
        saveRequest = id;
        pendingFile = bytes;
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(mime)
            .putExtra(Intent.EXTRA_TITLE, name);
        try {
            startActivityForResult(intent, SAVE_FILE_REQUEST);
        } catch (ActivityNotFoundException error) {
            saveRequest = null;
            pendingFile = null;
            reply(id, false);
        }
    }

    private boolean saveInDownloads(byte[] bytes, String name, String mime) {
        Uri uri = null;
        try {
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            values.put(MediaStore.MediaColumns.MIME_TYPE, mime);
            values.put(MediaStore.MediaColumns.IS_PENDING, 1);
            uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri != null && writeFile(uri, bytes)) {
                values.clear();
                values.put(MediaStore.MediaColumns.IS_PENDING, 0);
                if (getContentResolver().update(uri, values, null, null) == 1) return true;
            }
        } catch (RuntimeException error) {
            android.util.Log.w("Suiri", "Falha ao salvar em Downloads", error);
        }
        if (uri != null) {
            try {
                getContentResolver().delete(uri, null, null);
            } catch (RuntimeException error) {
                android.util.Log.w("Suiri", "Falha ao limpar arquivo", error);
            }
        }
        return false;
    }

    @Override protected void onDestroy() {
        if(liquid!=null)liquid.close();
        if(voice!=null)voice.close();
        super.onDestroy();
    }
    private final class NativeBridge {
        @JavascriptInterface public String liquidStatus(){return liquid.status();}
        @JavascriptInterface public String liquidLastError(){return liquid.lastError();}
        @JavascriptInterface public boolean liquidInstallEngine(){return liquid.installEngine();}
        @JavascriptInterface public String voiceStatus(){return voice.status();}
        @JavascriptInterface public String voiceTake(){return voice.take();}
        @JavascriptInterface public void voiceListen(boolean online){voice.listen(online);}
        @JavascriptInterface public void voiceFinish(){voice.finishListening();}
        @JavascriptInterface public void voiceSpeak(String text){voice.speak(text);}
        @JavascriptInterface public void voiceStop(){voice.stop();}
        @JavascriptInterface public boolean liquidAsk(String model,String prompt,String img,String id){return id!=null&&id.matches("[a-f0-9-]{36}")&&liquid.ask(model,prompt,img,id);}
        @JavascriptInterface public boolean liquidFetch(String model,String id){return id!=null&&id.matches("[a-f0-9-]{36}")&&liquid.fetch(model,id,false);}
        @JavascriptInterface public boolean liquidDownload(String model,String id,boolean consent){
            return id!=null&&id.matches("[a-f0-9-]{36}")&&liquid.fetch(model,id,consent);
        }
        @JavascriptInterface public boolean liquidRemove(String model){return liquid.remove(model);}
        @JavascriptInterface public String liquidTake(String id){return liquid.take(id);}
        @JavascriptInterface public void liquidCancel(){liquid.cancel();}
        @JavascriptInterface public void liquidClear(){liquid.clear();}
        @JavascriptInterface public void googleSignIn(String clientId, String nonce) {
            runOnUiThread(() -> {
                if (web.getUrl() == null || !isLocal(Uri.parse(web.getUrl())) || isFinishing()
                    || nonce == null || !nonce.matches("[0-9a-f]{64}") || clientId == null
                    || !clientId.matches("[0-9][a-zA-Z0-9._-]*[.]apps[.]googleusercontent[.]com")) return;
                try {
                    Class.forName("br.com.suiri.empresa.GoogleSuiri")
                        .getMethod("start", Activity.class, String.class, String.class, android.webkit.ValueCallback.class)
                        .invoke(null, MainActivity.this, clientId, nonce, (android.webkit.ValueCallback<String>) token -> {
                            if (!isFinishing() && !isDestroyed() && web.getUrl()!=null && isLocal(Uri.parse(web.getUrl()))) {
                                web.evaluateJavascript("window.suiriGoogleResultado?.(" + JSONObject.quote(nonce)
                                    + "," + (token == null ? "null" : JSONObject.quote(token)) + ")", null);
                            }
                        });
                } catch (ReflectiveOperationException | LinkageError e) {
                    web.evaluateJavascript("window.suiriGoogleResultado?.(" + JSONObject.quote(nonce) + ",null)", null);
                }
            });
        }

        @JavascriptInterface public boolean offlineEnabled(String user, String company) {
            return offlineAccess.enabled(user, company);
        }
        @JavascriptInterface public void offlineRetain(String user, String company) {
            offlineAccess.retainOnly(user, company);
        }
        @JavascriptInterface public boolean offlineSave(String snapshot, boolean enroll) {
            return offlineAccess.save(snapshot, enroll);
        }
        @JavascriptInterface public void offlineOpen() {
            runOnUiThread(() -> offlineAccess.open());
        }
        @JavascriptInterface public String offlinePending(String user,String company) {
            return offlineAccess.pendingEvents(user,company);
        }
        @JavascriptInterface public boolean offlineAck(String user,String company,String id) {
            return offlineAccess.acknowledgeEvent(user,company,id);
        }
        @JavascriptInterface public void offlineClose() { offlineAccess.close(); }
        @JavascriptInterface public void offlineClear() { offlineAccess.clear(); }

        @JavascriptInterface public void printReport(String id, String html, String name, boolean landscape) {
            runOnUiThread(() -> {
                PrintManager manager = (PrintManager) getSystemService(PRINT_SERVICE);
                if (manager == null || html == null || html.length() > 12_000_000 || name == null || isFinishing()) {
                    reply(id, false);
                    return;
                }
                WebView documentView = new WebView(MainActivity.this);
                documentView.getSettings().setAllowFileAccess(false);
                documentView.getSettings().setAllowContentAccess(false);
                documentView.getSettings().setBlockNetworkLoads(true);
                documentView.setWebViewClient(new WebViewClient() {
                    private boolean started;

                    @Override public void onPageFinished(WebView view, String url) {
                        if (started) return;
                        started = true;
                        if (isFinishing()) {
                            view.destroy();
                            reply(id, false);
                            return;
                        }
                        try {
                            PrintDocumentAdapter document = view.createPrintDocumentAdapter(name);
                            PrintDocumentAdapter adapter = new PrintDocumentAdapter() {
                                @Override public void onStart() { document.onStart(); }

                                @Override public void onLayout(PrintAttributes oldAttributes, PrintAttributes newAttributes,
                                        CancellationSignal signal, LayoutResultCallback callback, Bundle extras) {
                                    document.onLayout(oldAttributes, newAttributes, signal, callback, extras);
                                }

                                @Override public void onWrite(PageRange[] pages, ParcelFileDescriptor target,
                                        CancellationSignal signal, WriteResultCallback callback) {
                                    document.onWrite(pages, target, signal, callback);
                                }

                                @Override public void onFinish() {
                                    try { document.onFinish(); }
                                    finally { view.destroy(); }
                                }
                            };
                            PrintAttributes.MediaSize size = PrintAttributes.MediaSize.ISO_A4;
                            manager.print(name, adapter, new PrintAttributes.Builder()
                                .setMediaSize(landscape ? size.asLandscape() : size.asPortrait()).build());
                            reply(id, true);
                        } catch (RuntimeException error) {
                            view.destroy();
                            reply(id, false);
                        }
                    }
                });
                documentView.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
            });
        }

        @JavascriptInterface public void ready() {
            runOnUiThread(() -> {
                ready = true;
                dispatchOpenAlerts();
            });
        }

        @JavascriptInterface public boolean iniciarPermissoes() {
            return !getPreferences(MODE_PRIVATE).getBoolean("permissoes_iniciais_v1", false);
        }

        @JavascriptInterface public void registrarPermissoesIniciais() {
            getPreferences(MODE_PRIVATE).edit().putBoolean("permissoes_iniciais_v1", true).apply();
        }

        @JavascriptInterface public boolean possuiAtualizacaoOficial() {
            return AtualizacaoSuiri.disponivel(MainActivity.this);
        }

        @JavascriptInterface public void consultarAtualizacao(String id, boolean instalar) {
            runOnUiThread(() -> MainActivity.this.consultarAtualizacao(id, instalar));
        }

        @JavascriptInterface public void palette(boolean dark) {
            runOnUiThread(() -> setPalette(dark));
        }

        @JavascriptInterface public void open(String url) {
            runOnUiThread(() -> openExternal(url));
        }

        @JavascriptInterface public void shareWhatsApp(String id, String text) {
            runOnUiThread(() -> {
                if (text == null || text.isEmpty() || text.length() > 60000) {
                    reply(id, false);
                    return;
                }
                Intent intent = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
                for (String app : new String[] {"com.whatsapp", "com.whatsapp.w4b"}) {
                    try {
                        startActivity(intent.setPackage(app));
                        reply(id, true);
                        return;
                    } catch (ActivityNotFoundException | SecurityException unavailable) {
                        // Try the next supported WhatsApp app.
                    }
                }
                reply(id, false);
            });
        }

        @JavascriptInterface public void bindAlerts(String identity) {
            if (identity == null || identity.length() > 120 || !identity.startsWith("suiri-alertas:")) return;
            try {
                PushSession.bind(MainActivity.this, identity);
            } catch (JSONException ignored) {
                PushSession.clear(MainActivity.this);
            }
        }

        @JavascriptInterface public void notifyDetails(String events) {
            runOnUiThread(() -> displayNotifications(events));
        }

        @JavascriptInterface public void clearNotifications() {
            runOnUiThread(() -> notifications.cancelAll());
        }

        @JavascriptInterface public void cancelNotificationCategory(String kind) {
            if (kind == null || !kind.matches("[a-zA-Z]+")) return;
            String prefix = kind + ":";
            runOnUiThread(() -> {
                for (StatusBarNotification notification : notifications.getActiveNotifications()) {
                    String tag = notification.getTag();
                    if (tag != null && tag.startsWith(prefix)) notifications.cancel(tag, notification.getId());
                }
            });
        }

        @JavascriptInterface public void requestPush(String id, String identity) {
            runOnUiThread(() -> registerPush(id, identity));
        }

        @JavascriptInterface public void pushCategories(String session, String categories) {
            if (categories != null && categories.length() <= 256) PushSession.categories(MainActivity.this, session, categories);
        }

        @JavascriptInterface public void clearPush() {
            PushSession.clear(MainActivity.this);
        }

        @JavascriptInterface public void requestNotifications(String id) {
            runOnUiThread(() -> MainActivity.this.requestDevicePermission(id, "notificacoes"));
        }

        @JavascriptInterface public String permissionState() {
            JSONObject state = new JSONObject();
            try {
                boolean requestNotifications = Build.VERSION.SDK_INT >= 33 && !has(Manifest.permission.POST_NOTIFICATIONS);
                state.put("notificacoes", allowedNotifications() ? "permitidas" : requestNotifications ? "pendentes" : "bloqueadas");
                state.put("localizacao", has(Manifest.permission.ACCESS_FINE_LOCATION) ? "precisa"
                    : has(Manifest.permission.ACCESS_COARSE_LOCATION) ? "aproximada" : "pendente");
                state.put("localizacaoLigada", locationEnabled());
                state.put("camera", has(Manifest.permission.CAMERA));
                state.put("som", notificationSoundState());
                state.put("podeAtivarSom", LEGACY_CHANNEL.equals(alertChannel));
                return state.toString();
            } catch (JSONException error) {
                return "{}";
            }
        }

        @JavascriptInterface public void requestDevicePermission(String id, String kind) {
            runOnUiThread(() -> MainActivity.this.requestDevicePermission(id, kind == null ? "" : kind));
        }

        @JavascriptInterface public void openPermissionSettings(String kind) {
            runOnUiThread(() -> openDeviceSettings(kind));
        }

        @JavascriptInterface public void useSuiriSound() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT < 26 || !LEGACY_CHANNEL.equals(alertChannel)) return;
                createSoundChannel(notifications.getNotificationChannel(LEGACY_CHANNEL));
                alertChannel = SOUND_CHANNEL;
                PushSession.channel(MainActivity.this, alertChannel);
                getPreferences(MODE_PRIVATE).edit().putBoolean("usar_som_suiri", true).apply();
                web.evaluateJavascript("window.dispatchEvent(new Event('suiri-android-permissoes'))", null);
            });
        }

        @JavascriptInterface public void saveFile(String id, String encoded, String name, String mime) {
            if (encoded == null || encoded.length() > 60_000_000 || name == null
                    || !("text/csv".equals(mime) || "application/pdf".equals(mime)
                        || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet".equals(mime))) {
                runOnUiThread(() -> reply(id, false));
                return;
            }
            String safeName = name.replace('/', '_').replace('\\', '_').replace('\r', '_').replace('\n', '_').trim();
            if (safeName.isEmpty()) {
                runOnUiThread(() -> reply(id, false));
                return;
            }
            byte[] bytes;
            try {
                bytes = Base64.decode(encoded, Base64.DEFAULT);
            } catch (IllegalArgumentException error) {
                runOnUiThread(() -> reply(id, false));
                return;
            }
            if (Build.VERSION.SDK_INT >= 29) {
                boolean saved = saveInDownloads(bytes, safeName, mime);
                runOnUiThread(() -> reply(id, saved));
            } else {
                runOnUiThread(() -> pickSaveDestination(id, bytes, safeName, mime));
            }
        }
    }
}

