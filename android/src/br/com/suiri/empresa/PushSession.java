package br.com.suiri.empresa;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.BitmapFactory;
import android.os.Build;
import android.text.TextUtils;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.UUID;
import org.json.JSONObject;
import org.json.JSONException;

final class PushSession {
    private static java.lang.ref.WeakReference<MainActivity> active = new java.lang.ref.WeakReference<>(null);
    static synchronized void observe(MainActivity activity) {
        active = new java.lang.ref.WeakReference<>(activity);
    }
    static synchronized void detach(MainActivity activity) {
        if (active.get() == activity) active.clear();
    }
    static synchronized void signal() {
        MainActivity activity = active.get();
        if (activity != null) activity.pushChanged();
    }
    private static final String PREFS = "suiri_push";

    private static SharedPreferences storage(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static synchronized JSONObject bind(Context context, String identity) throws JSONException {
        SharedPreferences prefs = storage(context);
        String install = prefs.getString("instalacao", null);
        String session = prefs.getString("sessao", null);
        if (!identity.equals(prefs.getString("conta", null)) || session == null || install == null) {
            NotificationManager manager = context.getSystemService(NotificationManager.class);
            if (manager != null) manager.cancelAll();
            install = UUID.randomUUID().toString();
            session = UUID.randomUUID().toString();
            prefs.edit().putString("instalacao", install).putString("sessao", session)
                .putString("conta", identity).remove("categorias").remove("vistos").apply();
        }
        return new JSONObject().put("instalacao", install).put("sessao", session);
    }

    static synchronized void clear(Context context) {
        storage(context).edit().remove("conta").remove("sessao").remove("categorias").remove("vistos").apply();
    }

    static synchronized boolean matches(Context context, String session) {
        return session != null && session.equals(storage(context).getString("sessao", null));
    }

    static synchronized void categories(Context context, String session, String categories) {
        if (matches(context, session)) storage(context).edit().putString("categorias", categories).apply();
    }

    static void channel(Context context, String channel) {
        storage(context).edit().putString("canal", channel).apply();
    }

    static synchronized void show(Context context, Map<String, String> data) {
        String id = data.get("id");
        String category = data.get("categoria");
        if (!matches(context, data.get("sessao")) || id == null || category == null) return;
        SharedPreferences prefs = storage(context);
        if (!Arrays.asList(prefs.getString("categorias", "").split(",")).contains(category)) return;

        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null || !manager.areNotificationsEnabled()
            || (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED)) return;

        Notification.Builder builder;
        if (Build.VERSION.SDK_INT >= 26) {
            String channelId = prefs.getString("canal", null);
            if (channelId == null) return;
            NotificationChannel channel = manager.getNotificationChannel(channelId);
            if (channel == null || channel.getImportance() == NotificationManager.IMPORTANCE_NONE) return;
            builder = new Notification.Builder(context, channelId);
        } else {
            builder = new Notification.Builder(context).setPriority(Notification.PRIORITY_HIGH)
                .setSound(NotificationSoundProvider.soundUri(context)).setDefaults(Notification.DEFAULT_VIBRATE);
        }
        Intent intent = new Intent(context, MainActivity.class).setAction(MainActivity.ALERT_ACTION);
        PendingIntent pending = PendingIntent.getActivity(context, 0, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        try {
            long when = Long.parseLong(data.getOrDefault("instante", "0"));
            if (when > 0) builder.setWhen(when).setShowWhen(true);
        } catch (NumberFormatException ignored) { /* Usa o horário do Android. */ }
        String body = data.getOrDefault("detalhe", "Abra o Suíri Empresa para ver os detalhes.");
        Notification.Builder redacted = Build.VERSION.SDK_INT >= 26
            ? new Notification.Builder(context, prefs.getString("canal", "")) : new Notification.Builder(context);
        Notification publicNotice = redacted.setSmallIcon(R.drawable.ic_alert)
            .setContentTitle("Novo aviso do Suíri").setContentText("Abra o app para ver os detalhes.")
            .setShowWhen(false).build();
        Notification notice = builder.setSmallIcon(R.drawable.ic_alert)
            .setLargeIcon(BitmapFactory.decodeResource(context.getResources(), R.mipmap.ic_launcher_foreground))
            .setColor(context.getColor(R.color.suiri_alert_accent))
            .setContentTitle(data.getOrDefault("titulo", "Novo aviso do Suíri")).setContentText(body)
            .setStyle(new Notification.BigTextStyle().bigText(body)).setContentIntent(pending)
            .setAutoCancel(true).setOnlyAlertOnce(true).setVisibility(Notification.VISIBILITY_PRIVATE)
            .setPublicVersion(publicNotice).build();
        String key = data.get("chave");
        if (key == null || !key.startsWith(category + ":")) key = id;
        publish(prefs, manager, key, notice);
    }

    static synchronized void local(Context context, String identity, String key, Notification notice) {
        SharedPreferences prefs = storage(context);
        if (identity == null || !identity.equals(prefs.getString("conta", null))) return;
        publish(prefs, context.getSystemService(NotificationManager.class), key, notice);
    }

    // As duas origens mantêm o mesmo bloqueio até a gravação. Uma entrega tardia
    // não deve reabrir um aviso que o usuário já descartou.
    private static boolean publish(SharedPreferences prefs, NotificationManager manager, String id, Notification notice) {
        if (manager == null || TextUtils.isEmpty(id) || id.length() > 256 || id.indexOf('|') >= 0) return false;
        LinkedHashSet<String> seen = new LinkedHashSet<>(Arrays.asList(prefs.getString("vistos", "").split("\\|")));
        if (seen.contains(id)) return false;
        try {
            manager.notify(id, 1, notice);
        } catch (SecurityException revoked) {
            return false;
        }
        seen.add(id);
        while (seen.size() > 1500) seen.remove(seen.iterator().next());
        prefs.edit().putString("vistos", TextUtils.join("|", seen)).apply();
        return true;
    }
}
