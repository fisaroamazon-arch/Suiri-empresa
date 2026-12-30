package br.com.suiri.empresa;

import android.app.Activity;
import android.webkit.ValueCallback;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialOption;
import androidx.credentials.exceptions.NoCredentialException;
import com.google.android.libraries.identity.googleid.GetGoogleIdOption;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

public final class GoogleSuiri {
    private GoogleSuiri() {}
    public static void start(Activity activity, String clientId, String nonce, ValueCallback<String> done) {
        request(activity, clientId, nonce, done, false);
    }
    private static void request(Activity activity, String clientId, String nonce, ValueCallback<String> done, boolean allAccounts) {
        if (activity.isFinishing() || activity.isDestroyed()) return;
        CredentialOption option = allAccounts
            ? new GetGoogleIdOption.Builder().setServerClientId(clientId).setNonce(nonce)
                .setFilterByAuthorizedAccounts(false).setAutoSelectEnabled(false).build()
            : new GetSignInWithGoogleOption.Builder(clientId).setNonce(nonce).build();
        GetCredentialRequest req = new GetCredentialRequest.Builder().addCredentialOption(option).build();
        CredentialManager.create(activity).getCredentialAsync(activity, req, null, activity::runOnUiThread,
            new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                @Override public void onResult(GetCredentialResponse result) {
                    String token;
                    try {
                        token = GoogleIdTokenCredential.createFrom(result.getCredential().getData()).getIdToken();
                    } catch (Exception invalid) { token = null; }
                    done.onReceiveValue(token);
                }
                @Override public void onError(GetCredentialException error) {
                    // Uma única segunda opção se o provedor não encontrou credenciais.
                    // Cancelamento explícito nunca reabre o seletor.
                    if (!allAccounts && error instanceof NoCredentialException) {
                        request(activity, clientId, nonce, done, true);
                        return;
                    }
                    done.onReceiveValue(error instanceof GetCredentialCancellationException ? "" : null);
                }
            });
    }
}
