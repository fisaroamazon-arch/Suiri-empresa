package br.com.suiri.empresa;

import android.app.Activity;
import android.webkit.ValueCallback;
import androidx.credentials.CredentialManager;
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
        GetSignInWithGoogleOption option = new GetSignInWithGoogleOption.Builder(clientId)
            .setNonce(nonce).build();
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
                    done.onReceiveValue(error instanceof GetCredentialCancellationException ? "" : null);
                }
            });
    }
}
