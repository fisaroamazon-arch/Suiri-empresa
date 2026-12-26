package br.com.suiri.empresa;

import android.content.Context;
import android.webkit.ValueCallback;
import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.FirebaseMessaging;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

public final class FirebasePush extends FirebaseMessagingService {
    public static void token(Context context, ValueCallback<String> callback) {
        try {
            if (FirebaseApp.getApps(context).isEmpty() && FirebaseApp.initializeApp(context) == null) {
                callback.onReceiveValue(null);
                return;
            }
            FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task ->
                callback.onReceiveValue(task.isSuccessful() ? task.getResult() : null));
        } catch (IllegalStateException | IllegalArgumentException unavailable) {
            callback.onReceiveValue(null);
        }
    }

    @Override public void onNewToken(String token) {
        // Nunca transportar o token por broadcast. A tela pede o valor atual ao FCM.
        PushSession.signal();
    }

    @Override public void onMessageReceived(RemoteMessage message) {
        PushSession.show(this, message.getData());
    }
}
